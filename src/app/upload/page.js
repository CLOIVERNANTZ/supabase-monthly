"use client";

import { useState } from 'react';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { supabase } from '@/lib/supabase';
import { processRawData, extractRowsFromMatrix, deduplicateUtilityRows, computeSmartSyncDiff } from '@/utils/parser';
import { UploadCloud, AlertCircle, CheckCircle2, ChevronRight, ToggleLeft, ToggleRight } from 'lucide-react';

const OUTLET_CHUNK_SIZE = 40;
const DELETE_ID_CHUNK_SIZE = 100;
const DB_BATCH_SIZE = 500;
const yieldToMain = () => new Promise(resolve => setTimeout(resolve, 0));

export default function UploadPage() {
  const [files, setFiles] = useState([]);
  const [data, setData] = useState([]);
  const [parsedData, setParsedData] = useState([]);
  const [uploadMonth, setUploadMonth] = useState('');
  const [isBulk, setIsBulk] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [message, setMessage] = useState(null);
  const [debugInfo, setDebugInfo] = useState('');
  
  const parseCsvOrTextFile = (file) => {
    return new Promise((resolve) => {
      Papa.parse(file, {
        skipEmptyLines: true,
        delimitersToGuess: [',', '\t', ';', '|'],
        complete: (results) => {
          const matrix = results?.data || [];
          const extracted = extractRowsFromMatrix(matrix);
          if (extracted.rows.length > 0) {
            resolve({
              file: file.name,
              data: extracted.rows,
              info: `CSV/Text (header baris ${extracted.headerRowIndex + 1}, ${extracted.rows.length} baris)`,
              error: null
            });
          } else {
            resolve({
              file: file.name,
              data: [],
              info: '',
              error: 'Header/kolom valid (Journal Entry, TRX Date, Account Number) tidak ditemukan.'
            });
          }
        },
        error: (err) => {
          resolve({ file: file.name, data: [], info: '', error: err?.message || 'Gagal membaca file teks/CSV.' });
        }
      });
    });
  };

  const parseFile = async (file) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
      return parseCsvOrTextFile(file);
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(arrayBuffer), {
        type: 'array',
        cellDates: true,
        dense: true,
      });

      let fileRows = [];
      const sheetLogs = [];

      for (const wsname of wb.SheetNames) {
        const ws = wb.Sheets[wsname];
        if (!ws) continue;
        const rawData = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        const extracted = extractRowsFromMatrix(rawData);
        if (extracted.rows.length > 0) {
          fileRows.push(...extracted.rows);
          sheetLogs.push(`${wsname} (header baris ${extracted.headerRowIndex + 1}: ${extracted.rows.length} baris)`);
        }
      }

      if (fileRows.length > 0) {
        return {
          file: file.name,
          data: fileRows,
          info: `Excel [${sheetLogs.join(', ')}]`,
          error: null
        };
      }
    } catch (err) {
      console.warn('XLSX parse failed for', file.name, 'trying CSV/text fallback...', err);
    }

    // Fallback for text/TSV/HTML-like files saved with .xls extension
    return parseCsvOrTextFile(file);
  };

  const handleFileUpload = async (e) => {
    const selectedFiles = Array.from(e.target.files);
    if (selectedFiles.length === 0) return;
    
    setFiles(selectedFiles);
    setIsLoading(true);
    setData([]);
    setParsedData([]);
    setMessage(null);
    setDebugInfo('');
    setProgressText(`Menyiapkan ${selectedFiles.length} file...`);
    
    let allData = [];
    let fileLogs = [];
    let successCount = 0;
    
    for (let i = 0; i < selectedFiles.length; i++) {
      const file = selectedFiles[i];
      setProgressText(`Membaca file ${i + 1}/${selectedFiles.length}: ${file.name}...`);
      await yieldToMain();

      const result = await parseFile(file);
      if (result.data.length > 0) {
        allData.push(...result.data);
        successCount++;
        fileLogs.push(`[OK] ${result.file} -> ${result.info}`);
      } else {
        fileLogs.push(`[GAGAL] ${result.file} -> ${result.error}`);
      }
    }
    
    setData(allData);
    setDebugInfo(fileLogs.join('\n'));
    setProgressText('');
    setIsLoading(false);
    
    if (successCount === 0) {
      setMessage({ type: 'error', text: 'Tidak ada data valid yang berhasil dibaca dari file yang dipilih.' });
    } else {
      setMessage({ type: 'success', text: `Berhasil membaca data mentah dari ${successCount}/${selectedFiles.length} file. Total ${allData.length.toLocaleString('id-ID')} baris.` });
    }
  };
  
  const handleProcess = () => {
    if (!isBulk && !uploadMonth) {
      setMessage({ type: 'error', text: 'Silakan pilih bulan upload atau gunakan mode Bulk.' });
      return;
    }
    if (data.length === 0) {
      setMessage({ type: 'error', text: 'Data kosong. Silakan upload file.' });
      return;
    }
    
    // YYYY-MM-01 format for easy comparison
    const formattedMonth = isBulk ? null : `${uploadMonth}-01`; 
    
    // Pass setDebugInfo to capture debug logs
    setDebugInfo('');
    const result = processRawData(data, formattedMonth, null, isBulk, (logs) => {
      setDebugInfo(logs);
    });
    
    setParsedData(result);
    setMessage({ type: 'success', text: `Berhasil memproses ${result.length.toLocaleString('id-ID')} baris data valid utilitas (siap upload tanpa duplikat).` });
  };
  
  const handleUploadToDB = async () => {
    if (parsedData.length === 0) return;
    setIsLoading(true);
    setMessage(null);
    setProgressText('Menyiapkan data upload...');
    
    let currentStep = 'Inisialisasi';
    try {
      // Helper function to chunk large arrays
      const chunkArray = (arr, size) => Array.from({ length: Math.ceil(arr.length / size) }, (v, i) => arr.slice(i * size, i * size + size));

      // 0. Ensure zero conflict-key duplicates before calculating audit logs or chunking
      const { uniqueRows: uploadRows, duplicateCount } = deduplicateUtilityRows(parsedData);

      // 1. Unique months and outlets in the uploaded file
      const uniqueMonths = [...new Set(uploadRows.map(r => r.upload_month))];
      const uniqueOutlets = [...new Set(uploadRows.map(r => r.outlet_code))];
      const outletChunks = chunkArray(uniqueOutlets, OUTLET_CHUNK_SIZE);
      
      // 2. Fetch Master Group mapping for the uploaded outlets FIRST so we can use it
      currentStep = 'Mengambil Master Group Outlet';
      const outletMapping = [];
      for (let i = 0; i < outletChunks.length; i++) {
        setProgressText(`${currentStep} (chunk ${i + 1}/${outletChunks.length})...`);
        const { data, error: mapErr } = await supabase
          .from('a_master_outlet')
          .select('outlet_code, custom_groups')
          .in('outlet_code', outletChunks[i]);
        if (mapErr) throw mapErr;
        outletMapping.push(...(data || []));
      }
      
      const outletGroupMap = {};
      outletMapping.forEach(row => {
        let g = 'OTHERS';
        const cg = row.custom_groups || [];
        if (cg.includes('LIFESTYLE')) g = 'LIFESTYLE';
        else if (cg.includes('SG')) g = 'SG';
        else if (cg.includes('SH')) g = 'SH';
        
        outletGroupMap[row.outlet_code] = g;
      });

      // 3. Fetch OLD raw data for uploaded (month, outlet) scopes (paginated per chunk to avoid 1000-row limit)
      currentStep = 'Mengambil data lama untuk Smart Diff & Audit Log';
      const uploadedScopes = new Set(
        uploadRows.map(r => `${String(r.upload_month ?? '').trim().slice(0, 10)}||${String(r.outlet_code ?? '').trim()}`)
      );
      const oldData = [];
      for (let i = 0; i < outletChunks.length; i++) {
        setProgressText(`${currentStep} (outlet chunk ${i + 1}/${outletChunks.length})...`);
        let from = 0;
        const pageSize = 1000;
        while (true) {
          const { data, error: oldErr } = await supabase
            .from('a_utilities_raw')
            .select('id, upload_month, outlet_code, category, journal_entry, series, trx_date, account_number, account_description, debit_amount, credit_amount, reference, originating_document_number, cabang, is_cabang_differs')
            .in('upload_month', uniqueMonths)
            .in('outlet_code', outletChunks[i])
            .range(from, from + pageSize - 1);
          if (oldErr) throw oldErr;
          const batch = data || [];
          batch.forEach(row => {
            const scope = `${String(row.upload_month ?? '').trim().slice(0, 10)}||${String(row.outlet_code ?? '').trim()}`;
            if (uploadedScopes.has(scope)) {
              oldData.push(row);
            }
          });
          if (batch.length < pageSize) break;
          from += pageSize;
        }
      }
      
      const oldGrouped = {};
      oldData.forEach(row => {
        const groupName = outletGroupMap[row.outlet_code] || 'UNKNOWN';
        const key = `${row.upload_month}_${groupName}_${row.category}`;
        if (!oldGrouped[key]) oldGrouped[key] = 0;
        oldGrouped[key] += row.debit_amount || 0;
      });
      
      // 4. Calculate NEW summary data (from deduplicated uploadRows)
      const newGrouped = {};
      uploadRows.forEach(row => {
        const groupName = outletGroupMap[row.outlet_code] || 'UNKNOWN';
        const key = `${row.upload_month}_${groupName}_${row.category}`;
        if (!newGrouped[key]) newGrouped[key] = 0;
        newGrouped[key] += row.debit_amount;
      });
      
      // 5. Compare and generate Audit Logs
      const auditLogs = [];
      const allKeys = new Set([...Object.keys(oldGrouped), ...Object.keys(newGrouped)]);
      
      for (const key of allKeys) {
        const [month, group, category] = key.split('_');
        const oldVal = oldGrouped[key] || 0;
        const newVal = newGrouped[key] || 0;
        
        if (Math.abs(oldVal - newVal) > 0.01) {
          auditLogs.push({
            upload_month: month,
            group_name: group,
            category: category,
            old_amount: oldVal,
            new_amount: newVal
          });
        }
      }
      
      // 6. Compute Smart Skip + Replace diff (skip identical rows, only delete removed/replaced rows and upsert changed/new rows)
      currentStep = 'Membandingkan perubahan baris (Smart Skip + Replace)';
      setProgressText(`${currentStep}...`);
      const { idsToDelete, rowsToUpsert, skippedCount, totalScopes } = computeSmartSyncDiff(oldData, uploadRows);

      if (idsToDelete.length > 0) {
        currentStep = 'Menghapus baris lama/terhapus';
        const deleteChunks = chunkArray(idsToDelete, DELETE_ID_CHUNK_SIZE);
        let deletedSoFar = 0;
        for (let i = 0; i < deleteChunks.length; i++) {
          setProgressText(`${currentStep} (batch ${i + 1}/${deleteChunks.length} - ${deletedSoFar.toLocaleString('id-ID')}/${idsToDelete.length.toLocaleString('id-ID')} baris)...`);
          const { error: delErr } = await supabase
            .from('a_utilities_raw')
            .delete()
            .in('id', deleteChunks[i]);
          if (delErr) throw delErr;
          deletedSoFar += deleteChunks[i].length;
        }
      }
      
      // 7. Upsert only new/changed rows in 500-row chunks
      if (rowsToUpsert.length > 0) {
        currentStep = 'Upload baris baru/berubah ke DB';
        const dataChunks = chunkArray(rowsToUpsert, DB_BATCH_SIZE);
        let uploadedCount = 0;
        for (let i = 0; i < dataChunks.length; i++) {
          const chunk = dataChunks[i];
          currentStep = `Upload baris baru/berubah (batch ${i + 1}/${dataChunks.length})`;
          setProgressText(`${currentStep} - ${uploadedCount.toLocaleString('id-ID')}/${rowsToUpsert.length.toLocaleString('id-ID')} baris...`);
          const { error: insErr } = await supabase
            .from('a_utilities_raw')
            .upsert(chunk, { onConflict: 'journal_entry, trx_date, account_number, debit_amount, credit_amount' });
          if (insErr) throw insErr;
          uploadedCount += chunk.length;
        }
      }
      
      // 8. Save Audit Logs (chunked)
      if (auditLogs.length > 0) {
        currentStep = 'Menyimpan Audit Log';
        const auditChunks = chunkArray(auditLogs, DB_BATCH_SIZE);
        for (let i = 0; i < auditChunks.length; i++) {
          setProgressText(`${currentStep} (batch ${i + 1}/${auditChunks.length})...`);
          const { error: auditErr } = await supabase
            .from('a_utilities_audit_log')
            .insert(auditChunks[i]);
          if (auditErr) console.warn("Failed to save audit logs:", auditErr);
        }
      }
      
      const dupInfo = duplicateCount > 0 ? ` (${duplicateCount} duplikat file dilewati)` : '';
      if (idsToDelete.length === 0 && rowsToUpsert.length === 0) {
        setMessage({
          type: 'success',
          text: `Data sudah up-to-date! ${skippedCount.toLocaleString('id-ID')} baris (${totalScopes} scope bulan-outlet) sama persis & di-skip tanpa tulis ke DB${dupInfo}.`,
        });
      } else {
        setMessage({
          type: 'success',
          text: `Smart Skip + Replace berhasil! ${rowsToUpsert.length.toLocaleString('id-ID')} baris baru/berubah di-upload, ${idsToDelete.length.toLocaleString('id-ID')} baris terhapus dibersihkan, ${skippedCount.toLocaleString('id-ID')} baris identik di-skip${dupInfo}. ${auditLogs.length} jejak perubahan dicatat ke Riwayat Revisi.`,
        });
      }
      setParsedData([]);
      setFiles([]);
      const fileInput = document.getElementById('file-upload-input');
      if (fileInput) fileInput.value = '';
      
    } catch (error) {
      console.error("Upload Error Details:", error);
      
      // Log custom extraction for debugging
      let errMsg = "Unknown Error";
      if (error instanceof Error) {
        errMsg = error.message;
      } else if (error && typeof error === 'object') {
        errMsg = error.message || error.details || error.hint || JSON.stringify(error);
      } else {
        errMsg = String(error);
      }
      
      setMessage({ type: 'error', text: `Gagal pada tahap [${currentStep}]: ${errMsg}` });
    } finally {
      setProgressText('');
      setIsLoading(false);
    }
  };

  const differsCount = parsedData.filter(d => d.is_cabang_differs).length;

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-2xl font-bold text-slate-800">Upload Raw Data</h1>
          <button 
            onClick={() => setIsBulk(!isBulk)}
            className="flex items-center gap-2 px-4 py-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition-colors text-sm font-medium"
          >
            {isBulk ? <ToggleRight className="w-5 h-5 text-blue-600" /> : <ToggleLeft className="w-5 h-5 text-slate-400" />}
            Mode Bulk (Semua Periode)
          </button>
        </div>
        
        <div className="mb-6 max-w-md">
          <label className={`block text-sm font-medium mb-2 ${isBulk ? 'text-slate-400' : 'text-slate-700'}`}>
            Bulan Upload {isBulk && '(Diabaikan - Mengikuti TRX Date)'}
          </label>
          <input 
            type="month" 
            value={uploadMonth}
            onChange={(e) => setUploadMonth(e.target.value)}
            disabled={isBulk}
            className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none disabled:bg-slate-100 disabled:text-slate-400"
          />
        </div>
        
        <div className="border-2 border-dashed border-slate-300 rounded-xl p-8 flex flex-col items-center justify-center text-center hover:bg-slate-50 transition-colors">
          <UploadCloud className="w-12 h-12 text-blue-500 mb-4" />
          <h3 className="text-lg font-medium text-slate-700 mb-1">Pilih 1 atau Lebih File (Excel/CSV)</h3>
          <p className="text-slate-500 mb-4 text-sm">Upload banyak file sekaligus untuk diproses masal</p>
          <input 
            id="file-upload-input"
            type="file" 
            accept=".xlsx, .xls, .xlsm, .xlsb, .csv, .tsv" 
            multiple
            onChange={handleFileUpload}
            className="block w-full max-w-xs text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
          />
          {files.length > 0 && (
            <p className="mt-4 text-sm font-bold text-slate-700">{files.length} File Terpilih</p>
          )}
        </div>
        
        <div className="mt-6 flex justify-end">
          <button 
            onClick={handleProcess}
            disabled={files.length === 0 || (!isBulk && !uploadMonth) || isLoading}
            className="px-6 py-2 bg-slate-800 text-white font-medium rounded-lg hover:bg-slate-900 disabled:opacity-50 transition-all flex items-center gap-2"
          >
            Proses Data <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {progressText && (
        <div className="p-4 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-3 text-sm font-medium">
          <span className="inline-block w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <span>{progressText}</span>
        </div>
      )}
      
      {message && (
        <div className={`p-4 rounded-xl flex flex-col gap-2 ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-green-50 text-green-700 border border-green-200'}`}>
          <div className="flex items-center gap-3">
            {message.type === 'error' ? <AlertCircle className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
            <span>{message.text}</span>
          </div>
        </div>
      )}
      
      {debugInfo && (
        <div className="mt-6 p-4 bg-slate-900 text-green-400 font-mono text-xs rounded-xl overflow-x-auto">
          <h3 className="text-white font-bold mb-2">DEBUG INFO:</h3>
          <pre className="whitespace-pre-wrap">{debugInfo}</pre>
        </div>
      )}
      
      {parsedData.length > 0 && (
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h2 className="text-xl font-bold text-slate-800 mb-4">Preview Data</h2>
          
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
              <div className="text-sm text-slate-500">Total Baris</div>
              <div className="text-2xl font-bold text-slate-800">{parsedData.length}</div>
            </div>
            <div className="p-4 bg-blue-50 rounded-xl border border-blue-100">
              <div className="text-sm text-blue-600">Total Debit</div>
              <div className="text-xl font-bold text-blue-800">
                Rp {parsedData.reduce((acc, curr) => acc + curr.debit_amount, 0).toLocaleString('id-ID')}
              </div>
            </div>
            <div className="p-4 bg-red-50 rounded-xl border border-red-100">
              <div className="text-sm text-red-600">Total Credit</div>
              <div className="text-xl font-bold text-red-800">
                Rp {parsedData.reduce((acc, curr) => acc + curr.credit_amount, 0).toLocaleString('id-ID')}
              </div>
            </div>
            <div className={`p-4 rounded-xl border ${differsCount > 0 ? 'bg-orange-50 border-orange-200' : 'bg-green-50 border-green-200'}`}>
              <div className={`text-sm ${differsCount > 0 ? 'text-orange-600' : 'text-green-600'}`}>Outlet vs Cabang Beda</div>
              <div className={`text-xl font-bold ${differsCount > 0 ? 'text-orange-800' : 'text-green-800'}`}>
                {differsCount}
              </div>
            </div>
          </div>
          
          <div className="overflow-x-auto rounded-xl border border-slate-200 mb-6">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Tgl Jurnal</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Bulan DB</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Kategori</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Outlet</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Debit</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Status</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-slate-200">
                {parsedData.slice(0, 10).map((row, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-3 text-slate-600">
                      {new Date(row.trx_date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: '2-digit' })}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">{row.upload_month}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{row.category}</td>
                    <td className="px-4 py-3 font-medium text-blue-600">{row.outlet_code}</td>
                    <td className="px-4 py-3 text-slate-600">Rp {row.debit_amount.toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3">
                      {row.is_cabang_differs ? (
                        <span className="px-2 py-1 bg-orange-100 text-orange-700 text-xs rounded-md">Beda</span>
                      ) : (
                        <span className="px-2 py-1 bg-green-100 text-green-700 text-xs rounded-md">Sesuai</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {parsedData.length > 10 && (
              <div className="p-3 text-center text-sm text-slate-500 border-t border-slate-200 bg-slate-50">
                Menampilkan 10 dari {parsedData.length} baris data
              </div>
            )}
          </div>
          
          <div className="flex justify-end gap-4">
            <button 
              onClick={() => setParsedData([])}
              className="px-6 py-2 border border-slate-300 text-slate-700 font-medium rounded-lg hover:bg-slate-50 transition-all"
            >
              Batal
            </button>
            <button 
              onClick={handleUploadToDB}
              disabled={isLoading}
              className="px-6 py-2 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-all flex items-center gap-2"
            >
              {isLoading ? 'Mengupload...' : 'Smart Replace & Upload'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

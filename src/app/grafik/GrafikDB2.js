import React, { useState, useEffect, useMemo } from 'react';
import { supabase2 } from '@/lib/supabase2'; 
import { 
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer 
} from 'recharts';
import { TrendingUp, Activity, Download, Building2 } from 'lucide-react';

const generateSearchPeriods = (targetYear) => {
  if (!targetYear) return [];
  const yy = String(targetYear);
  const yShort = yy.slice(-2);
  
  const arrBulanUP = ["JAN", "FEB", "MAR", "APR", "MEI", "JUN", "JUL", "AGU", "SEP", "OKT", "NOV", "DES"];
  let periods = [];
  
  for (let i = 0; i < 12; i++) {
    const mmStr = String(i + 1).padStart(2, '0');
    periods.push(`${yy}-${mmStr}`);
    periods.push(`${arrBulanUP[i]} ${yShort}`, `${arrBulanUP[i]} ${yy}`);
    periods.push(`${arrBulanUP[i]}-${yShort}`, `${arrBulanUP[i]}-${yy}`);
  }
  return periods;
};

const DEFAULT_COLORS = ['#3b82f6', '#10b981', '#ef4444', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const formatCurrencyValue = (val) => new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0
}).format(val || 0);

const formatNumberValue = (val) => (val || 0).toLocaleString('id-ID');

const CustomGrafikTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-slate-900 text-white p-4 rounded-lg shadow-xl text-xs min-w-[200px]">
        <p className="font-bold mb-2 pb-2 border-b border-slate-700">{label}</p>
        {payload.map((entry, index) => {
           const key = entry.dataKey;
           const parts = key.split('_');
           const util = parts.slice(0, -1).join('_');
           const metric = parts[parts.length - 1];
           
           const monthData = entry.payload;
           const dispVal = monthData ? monthData[`${util}_${metric}_display`] : null;

           let formattedVal = dispVal;
           if (!formattedVal) {
             if (metric === 'total' || metric === 'tarif') formattedVal = formatCurrencyValue(entry.value);
             else if (metric === 'usage') formattedVal = formatNumberValue(entry.value);
           }

           return (
             <div key={index} className="flex items-center gap-2 my-1">
               <span 
                 className="w-2 h-2 rounded-full flex-shrink-0" 
                 style={{ backgroundColor: entry.color }}
               ></span>
               <span className="font-semibold text-slate-300">{util} - {metric === 'total' ? 'Total (Rp)' : metric === 'usage' ? 'Usage' : 'Tarif'}:</span>
               <span className="ml-auto text-right font-mono">{formattedVal}</span>
             </div>
           );
        })}
      </div>
    );
  }
  return null;
};
const KNOWN_COLORS = {
  'UEL': '#3b82f6', // Blue
  'UWT': '#10b981', // Green
  'UGS': '#ef4444', // Red
  'UEL GDG': '#f59e0b', // Yellow/Orange
};

const getUtilColor = (util, index) => {
  return KNOWN_COLORS[util] || DEFAULT_COLORS[index % DEFAULT_COLORS.length];
};

export default function GrafikDB2({ selectedOutlets = [], outletLabel = '', targetYear = '' }) {
  const db2Name = selectedOutlets.filter(Boolean).join(', ');
  const displayOutletName = outletLabel
    ? (db2Name && db2Name !== outletLabel ? `${outletLabel} (${db2Name})` : outletLabel)
    : (db2Name || '-');
  const [rawData, setRawData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  
  const [availableUtils, setAvailableUtils] = useState([]);
  
  const MAIN_UTILS = ['UEL', 'UEL GDG', 'UWT', 'UGS', 'PEM.LISTRIK'];
  const [selectedUtils, setSelectedUtils] = useState(MAIN_UTILS);
  const [selectedMetrics, setSelectedMetrics] = useState(['total', 'usage', 'tarif']);

  const [debugRow, setDebugRow] = useState(null);

  useEffect(() => {
    let isMounted = true;

    async function fetchData() {
      if (!selectedOutlets.length || !targetYear) {
        if (isMounted) {
            setRawData([]);
            setAvailableUtils([]);
        }
        return;
      }

      setLoading(true);
      setError(null);
      setDebugRow(null);

      // Gunakan ilike agar lebih kebal terhadap salah penulisan kapital/kecil
      const shortYear = targetYear.slice(-2);

      try {
        if (!supabase2) {
          throw new Error("Konfigurasi DB2 (NEXT_PUBLIC_SUPABASE_URL_2) tidak ditemukan di environment production.");
        }

        // 1. Fetch from progress_pajak_detail (PRIORITAS UTAMA: usage, tarif, periode_usage)
        const { data: pajakData, error: pajakError } = await supabase2
          .from('progress_pajak_detail')
          .select('outlet, utilitas, no_invoice, usage, tarif, inv_usage, dpp, ppn, periode, periode_usage, split_inv, split_tarif, split_usage')
          .in('outlet', selectedOutlets)
          .or(`periode.ilike.%${targetYear}%,periode.ilike.%${shortYear}%,periode_usage.ilike.%${targetYear}%,periode_usage.ilike.%${shortYear}%`);

        if (pajakError) throw pajakError;

        // 2. Fetch from payments (untuk fallback + pencocokan SPLIT via no_invoice â†’ noInv)
        const { data: paymentsData, error: paymentsError } = await supabase2
          .from('payments')
          .select('outlet, utility, totalNet, totalInv, tarif, usage, periode, status, noInv, split_inv, split_tarif, split_usage')
          .in('outlet', selectedOutlets)
          .or(`periode.ilike.%${targetYear}%,periode.ilike.%${shortYear}%`);

        if (paymentsError) throw paymentsError;

        const validPayments = (paymentsData || []).filter(row =>
          row.status !== 'REJECTED' && row.status !== 'VOID' && row.status !== 'CANCELLED'
        );

        // Lookup payments berdasarkan noInv (case-insensitive & trimmed)
        const paymentsByInv = {};
        const splitPaymentsByInv = {};
        validPayments.forEach(row => {
          if (row.noInv) {
            const invKey = String(row.noInv).trim().toUpperCase();
            const utilKey = row.utility ? String(row.utility).trim().toUpperCase() : '';
            if (utilKey) paymentsByInv[`${invKey}_${utilKey}`] = row;
            if (!paymentsByInv[invKey]) paymentsByInv[invKey] = row;

            if (row.status && String(row.status).trim().toUpperCase().startsWith('SPLIT')) {
              if (utilKey) splitPaymentsByInv[`${invKey}_${utilKey}`] = row;
              if (!splitPaymentsByInv[invKey]) splitPaymentsByInv[invKey] = row;
            }
          }
        });

        // Set noInv yang sudah di-cover pajak (hindari double count dari payments)
        const pajakInvSet = new Set();

        // Helper: format angka lokal tanpa desimal, toleran null/0
        const fmtNum = (v) => {
          if (v == null || v === '') return '0';
          const n = Number(v);
          if (isNaN(n)) return String(v);
          return n.toLocaleString('id-ID', { maximumFractionDigits: 2 });
        };

        const validPajak = (pajakData || []).map(row => {
          const noInv = row.no_invoice ? String(row.no_invoice).trim() : null;
          const noInvKey = noInv ? noInv.toUpperCase() : null;
          const utilKey = row.utilitas ? String(row.utilitas).trim().toUpperCase() : '';

          // Periode: MUTLAK patokan dari tabel progress_pajak_detail!
          // Prioritas 1: periode_usage
          // Prioritas 2: periode (jika periode_usage kosong)
          const periodeEffektif = (row.periode_usage && String(row.periode_usage).trim() !== '')
            ? String(row.periode_usage).trim()
            : (row.periode ? String(row.periode).trim() : '');

          if (noInvKey) pajakInvSet.add(noInvKey);

          // ── ATURAN SPLIT: jika split_inv terisi di progress_pajak_detail ──
          const pajakSplitInv = Number(row.split_inv);
          if (row.split_inv != null && !isNaN(pajakSplitInv) && pajakSplitInv !== 0) {
            const pajakSplitTarif = Number(row.split_tarif) || 0;
            const pajakSplitUsage = Number(row.split_usage) || 0;

            // Cari payments dengan noInv sama (dan utility bila cocok) dan status SPLIT*
            const matchSplit = (noInvKey && utilKey ? splitPaymentsByInv[`${noInvKey}_${utilKey}`] : null)
              || (noInvKey ? splitPaymentsByInv[noInvKey] : null);

            // Payments HANYA mengambil angka split_inv, split_tarif, split_usage sebagai pembantu
            const pmtSplitInv   = matchSplit ? (Number(matchSplit.split_inv)   || 0) : 0;
            const pmtSplitTarif = matchSplit ? (Number(matchSplit.split_tarif) || 0) : 0;
            const pmtSplitUsage = matchSplit ? (Number(matchSplit.split_usage) || 0) : 0;

            // split_inv: progress_pajak_detail + payments
            const totalInv = pajakSplitInv + pmtSplitInv;

            // split_tarif: progress_pajak_detail | payments
            // Jika kedua sisi kosong / 0 → null (tabel tampilkan '-')
            let tarifDisplay = null;
            if (pajakSplitTarif > 0 && pmtSplitTarif > 0) {
              tarifDisplay = `${fmtNum(pajakSplitTarif)} | ${fmtNum(pmtSplitTarif)}`;
            } else if (pajakSplitTarif > 0) {
              tarifDisplay = fmtNum(pajakSplitTarif);
            } else if (pmtSplitTarif > 0) {
              tarifDisplay = fmtNum(pmtSplitTarif);
            }

            // split_usage: progress_pajak_detail | payments
            // Jika kedua sisi kosong / 0 → null (tabel tampilkan '-')
            let usageDisplay = null;
            if (pajakSplitUsage > 0 && pmtSplitUsage > 0) {
              usageDisplay = `${fmtNum(pajakSplitUsage)} | ${fmtNum(pmtSplitUsage)}`;
            } else if (pajakSplitUsage > 0) {
              usageDisplay = fmtNum(pajakSplitUsage);
            } else if (pmtSplitUsage > 0) {
              usageDisplay = fmtNum(pmtSplitUsage);
            }

            return {
              outlet: row.outlet,
              utility: row.utilitas,
              totalInv,
              totalNet: 0,
              tarif: pajakSplitTarif,
              usage: pajakSplitUsage,
              tarifDisplay,
              usageDisplay,
              periode: periodeEffektif, // MUTLAK dari progress_pajak_detail
              status: 'PAJAK_SPLIT',
              isSplit: true
            };
          }

          // ── ATURAN NORMAL (seperti sebelumnya) ──
          let totalInv = (row.inv_usage != null) ? Number(row.inv_usage) : ((Number(row.dpp) || 0) + (Number(row.ppn) || 0));
          let usage = Number(row.usage) || 0;
          let tarif = Number(row.tarif) || 0;

          // Fallback ke payments jika usage & tarif kosong
          if (usage === 0 && tarif === 0 && noInvKey) {
            const pRow = (utilKey ? paymentsByInv[`${noInvKey}_${utilKey}`] : null) || paymentsByInv[noInvKey];
            if (pRow) {
              usage = Number(pRow.usage) || 0;
              tarif = Number(pRow.tarif) || 0;
              if (totalInv === 0) totalInv = Number(pRow.totalInv) || Number(pRow.totalNet) || 0;
            }
          }

          return {
            outlet: row.outlet,
            utility: row.utilitas,
            totalInv,
            totalNet: 0,
            tarif,
            usage,
            periode: periodeEffektif, // MUTLAK dari progress_pajak_detail
            status: 'PAJAK'
          };
        });

        // Payments yang TIDAK di-cover oleh progress_pajak_detail → tetap masuk sebagai fallback
        // PENTING: Jangan masukkan payments yang berstatus SPLIT, karena baris SPLIT di payments
        // hanya bertindak sebagai pembantu split untuk progress_pajak_detail.
        const paymentsNotInPajak = validPayments.filter(row => {
          if (row.status && String(row.status).trim().toUpperCase().startsWith('SPLIT')) {
            return false;
          }
          const invKey = row.noInv ? String(row.noInv).trim().toUpperCase() : null;
          return !invKey || !pajakInvSet.has(invKey);
        }).map(row => ({
          outlet: row.outlet,
          utility: row.utility,
          totalInv: Number(row.totalInv) || Number(row.totalNet) || 0,
          totalNet: 0,
          tarif: Number(row.tarif) || 0,
          usage: Number(row.usage) || 0,
          periode: row.periode,
          status: row.status
        }));
        const validData = [...validPajak, ...paymentsNotInPajak];

        if (isMounted) {
            setRawData(validData);
            
            if (validData.length === 0) {
              // Jika kosong, kita coba fetch 1 baris bebas dari DB2 untuk melihat wujud datanya
              const { data: dbg, error: dbgErr } = await supabase2.from('payments').select('*').limit(1);
              setDebugRow({ 
                 status: 'EXECUTED', 
                 dataLength: dbg ? dbg.length : 0, 
                 error: dbgErr, 
                 sampleData: dbg && dbg.length > 0 ? dbg[0] : null 
              });
            }

            // Extract unique utilities
            const utils = [...new Set(validData.map(r => r.utility).filter(Boolean))];
            setAvailableUtils(utils);
        }
      } catch (err) {
        console.error('Error fetching DB2:', err);
        if (isMounted) setError(err.message || JSON.stringify(err));
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    fetchData();

    return () => {
      isMounted = false;
    };
  }, [selectedOutlets, targetYear]);

  const toggleMetric = (metric) => {
    setSelectedMetrics(prev => 
      prev.includes(metric) ? prev.filter(m => m !== metric) : [...prev, metric]
    );
  };

  const toggleUtil = (util) => {
    setSelectedUtils(prev => 
      prev.includes(util) ? prev.filter(u => u !== util) : [...prev, util]
    );
  };

  const monthLabels = MONTH_LABELS;

  const { chartData, summary } = useMemo(() => {
    const aggregated = MONTH_LABELS.map(month => ({ name: month }));
    
    // Initialize structure
    availableUtils.forEach(util => {
        aggregated.forEach(m => {
            m[`${util}_total`] = 0;
            m[`${util}_usage`] = 0;
            m[`${util}_tarif`] = 0;
            m[`${util}_tarif_display`] = null;  // null = tidak ada split, string = ada split
            m[`${util}_usage_display`] = null;
        });
    });

    let ytdTotal = 0;
    let monthTotals = new Array(12).fill(0);

    rawData.forEach(row => {
      if (!selectedUtils.includes(row.utility)) return; // Only process selected utils

      const util = row.utility;
      // Gunakan totalInv (Total Invoice / tagihan akhir) sebagai prioritas utama
      // karena totalNet belum termasuk pajak
      const nominalTotal = Number(row.totalInv) || Number(row.totalNet) || 0;
      const nominalUsage = Number(row.usage) || 0;
      const nominalTarif = Number(row.tarif) || 0;
      
      let monthIdx = -1;
      const str = String(row.periode || "").toUpperCase().trim();

      if (str.includes('-') && /^\d{4}-\d{2}$/.test(str.substring(0,7))) {
        monthIdx = parseInt(str.split('-')[1], 10) - 1; 
      } else {
        const monthMap = {
          'JANUARY': 0, 'JANUARI': 0, 'JAN': 0,
          'FEBRUARY': 1, 'FEBRUARI': 1, 'FEB': 1,
          'MARCH': 2, 'MARET': 2, 'MAR': 2,
          'APRIL': 3, 'APR': 3,
          'MAY': 4, 'MEI': 4,
          'JUNE': 5, 'JUNI': 5, 'JUN': 5,
          'JULY': 6, 'JULI': 6, 'JUL': 6,
          'AUGUST': 7, 'AGUSTUS': 7, 'AUGUSTUS': 7, 'AUG': 7, 'AGU': 7,
          'SEPTEMBER': 8, 'SEP': 8,
          'OCTOBER': 9, 'OKTOBER': 9, 'OCT': 9, 'OKT': 9,
          'NOVEMBER': 10, 'NOV': 10,
          'DECEMBER': 11, 'DESEMBER': 11, 'DEC': 11, 'DES': 11,
        };
        const sortedKeys = Object.keys(monthMap).sort((a, b) => b.length - a.length);
        for (const key of sortedKeys) {
          if (str.includes(key)) {
            monthIdx = monthMap[key];
            break;
          }
        }
      }
      
      if (monthIdx >= 0 && monthIdx < 12) {
        aggregated[monthIdx][`${util}_total`] += nominalTotal;
        aggregated[monthIdx][`${util}_usage`] += nominalUsage;
        
        // For Tarif, if multiple rows in same month, take average or max? Usually max or just override. 
        // We'll just take max for now to avoid summing rates.
        aggregated[monthIdx][`${util}_tarif`] = Math.max(aggregated[monthIdx][`${util}_tarif`], nominalTarif);

        // Untuk baris SPLIT: simpan string display "pajak|payments" untuk tabel
        if (row.isSplit) {
          const prevU = aggregated[monthIdx][`${util}_usage_display`];
          aggregated[monthIdx][`${util}_usage_display`] = prevU
            ? prevU + ' | ' + row.usageDisplay
            : row.usageDisplay;

          const prevT = aggregated[monthIdx][`${util}_tarif_display`];
          aggregated[monthIdx][`${util}_tarif_display`] = prevT
            ? prevT + ' | ' + row.tarifDisplay
            : row.tarifDisplay;
        }

        ytdTotal += nominalTotal;
        monthTotals[monthIdx] += nominalTotal;
      }
    });

    // Calculate Summary
    const activeMonthsCount = monthTotals.filter(t => t > 0).length;
    const avgMonthly = activeMonthsCount > 0 ? ytdTotal / activeMonthsCount : 0;
    
    let maxMonthValue = -1;
    let maxMonthIdx = -1;
    monthTotals.forEach((val, idx) => {
        if (val > maxMonthValue) {
            maxMonthValue = val;
            maxMonthIdx = idx;
        }
    });

    return { 
        chartData: aggregated, 
        summary: {
            ytd: ytdTotal,
            avg: avgMonthly,
            highestValue: maxMonthValue > 0 ? maxMonthValue : 0,
            highestMonth: maxMonthIdx >= 0 ? MONTH_LABELS[maxMonthIdx] : '-',
            activeMonths: activeMonthsCount
        }
    };
  }, [rawData, selectedUtils, availableUtils]);

  const formatCurrency = formatCurrencyValue;

  const formatShortRp = (val) => {
    if (val === 0) return '0';
    if (val >= 1e9) return `${(val / 1e9).toFixed(1)} M`;
    if (val >= 1e6) return `${(val / 1e6).toFixed(1)} Jt`;
    return `${val.toLocaleString('id-ID')}`;
  };

  const formatNumber = formatNumberValue;

  const handleExportPNG = () => {
    if (!selectedUtils.length || !selectedMetrics.length) return;

    const metricConfig = [
      { key: 'total', label: 'Total (Rp)', color: '#334155' },
      { key: 'usage', label: 'Usage', color: '#059669' },
      { key: 'tarif', label: 'Tarif', color: '#d97706' },
    ].filter(m => selectedMetrics.includes(m.key));

    if (metricConfig.length === 0) return;

    // Build table rows data
    const rowsToDraw = [];
    selectedUtils.forEach((util, uIdx) => {
      const utilColor = getUtilColor(util, uIdx);
      metricConfig.forEach((mCfg, mIdx) => {
        const cells = monthLabels.map((_, i) => {
          const val = chartData[i][`${util}_${mCfg.key}`];
          const dispVal = mCfg.key === 'total' ? null : chartData[i][`${util}_${mCfg.key}_display`];
          if (dispVal) return String(dispVal);
          return val > 0 ? formatNumber(val) : '-';
        });
        rowsToDraw.push({
          util,
          utilColor,
          isFirstMetricOfUtil: mIdx === 0,
          isLastMetricOfUtil: mIdx === metricConfig.length - 1,
          metricSpan: metricConfig.length,
          metricLabel: mCfg.label,
          textColor: mCfg.color,
          cells,
        });
      });
    });

    // Measure text widths using an offscreen canvas so columns fit cleanly in landscape
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');
    const fontRegular = '500 12px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
    const fontBold = '700 12px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';

    mCtx.font = fontBold;
    const utilColW = Math.max(
      136,
      ...selectedUtils.map(u => Math.ceil(mCtx.measureText(u).width) + 42)
    );
    const metricColW = 96;

    mCtx.font = fontRegular;
    const rawMonthWidths = monthLabels.map((mLabel, colIdx) => {
      let maxW = mCtx.measureText(mLabel.toUpperCase()).width;
      rowsToDraw.forEach(r => {
        const w = mCtx.measureText(r.cells[colIdx]).width;
        if (w > maxW) maxW = w;
      });
      return Math.max(92, Math.ceil(maxW) + 22);
    });

    // Ensure a clean landscape minimum width (~1480px inner table) by distributing extra space evenly
    const padX = 36;
    const padY = 32;
    const minTableW = 1420;
    const sumMonthW = rawMonthWidths.reduce((a, b) => a + b, 0);
    const currentTableW = utilColW + metricColW + sumMonthW;
    const extraPerMonth = currentTableW < minTableW
      ? Math.ceil((minTableW - currentTableW) / 12)
      : 0;
    const monthColWidths = rawMonthWidths.map(w => w + extraPerMonth);

    const tableW = utilColW + metricColW + monthColWidths.reduce((a, b) => a + b, 0);
    const headerBlockH = 74;
    const tableHeadH = 38;
    const rowH = 30;
    const tableBodyH = rowsToDraw.length * rowH;
    const summaryGap = 20;
    const summaryH = 80;

    const width = tableW + padX * 2;
    const height = padY * 2 + headerBlockH + tableHeadH + tableBodyH + summaryGap + summaryH;

    const dpr = 2; // High-res Retina PNG
    const canvas = document.createElement('canvas');
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Top Header Bar (Outlet Name + Year + Timestamp)
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(padX, padY + 4, 6, 44);

    ctx.fillStyle = '#0f172a';
    ctx.font = '800 24px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`OUTLET: ${displayOutletName}`, padX + 18, padY + 2);

    ctx.fillStyle = '#64748b';
    ctx.font = '600 13px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
    ctx.fillText(
      `Laporan Utilitas DB2  •  Tahun ${targetYear || '-'}  •  Utilitas: ${selectedUtils.join(', ')}`,
      padX + 18,
      padY + 34
    );

    const printedAt = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 12px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
    ctx.fillText(`Dicetak: ${printedAt}`, width - padX, padY + 8);

    // Divider line under header
    const tableTop = padY + headerBlockH;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, tableTop - 12);
    ctx.lineTo(width - padX, tableTop - 12);
    ctx.stroke();

    // Table Outer Box
    const totalTableH = tableHeadH + tableBodyH;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(padX, tableTop, tableW, totalTableH);

    // Table Header Background
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(padX, tableTop, tableW, tableHeadH);

    // Draw Table Header Texts & Column Separators
    ctx.fillStyle = '#475569';
    ctx.font = '700 11px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'middle';

    ctx.textAlign = 'left';
    ctx.fillText('UTILITAS', padX + 14, tableTop + tableHeadH / 2);
    ctx.fillText('METRIK', padX + utilColW + 12, tableTop + tableHeadH / 2);

    let xCursor = padX + utilColW + metricColW;
    monthLabels.forEach((mLabel, idx) => {
      const colW = monthColWidths[idx];
      // Vertical divider
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(xCursor, tableTop);
      ctx.lineTo(xCursor, tableTop + totalTableH);
      ctx.stroke();

      ctx.fillStyle = '#475569';
      ctx.textAlign = 'right';
      ctx.fillText(mLabel.toUpperCase(), xCursor + colW - 10, tableTop + tableHeadH / 2);
      xCursor += colW;
    });

    // Vertical dividers for Utilitas and Metrik columns
    ctx.strokeStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(padX + utilColW, tableTop);
    ctx.lineTo(padX + utilColW, tableTop + totalTableH);
    ctx.moveTo(padX + utilColW + metricColW, tableTop);
    ctx.lineTo(padX + utilColW + metricColW, tableTop + totalTableH);
    ctx.stroke();

    // Header bottom line
    ctx.beginPath();
    ctx.moveTo(padX, tableTop + tableHeadH);
    ctx.lineTo(padX + tableW, tableTop + tableHeadH);
    ctx.stroke();

    // Table Body Rows
    rowsToDraw.forEach((r, rowIdx) => {
      const y = tableTop + tableHeadH + rowIdx * rowH;

      // Subtle alternating band per metric row
      if (rowIdx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(padX + utilColW, y, tableW - utilColW, rowH);
      }

      // Left merged Utilitas cell background & label (drawn once per utility group)
      if (r.isFirstMetricOfUtil) {
        const groupH = r.metricSpan * rowH;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(padX + 1, y + 1, utilColW - 2, groupH - 2);

        const midY = y + groupH / 2;
        ctx.fillStyle = r.utilColor;
        ctx.beginPath();
        ctx.arc(padX + 16, midY, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#1e293b';
        ctx.font = fontBold;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(r.util, padX + 26, midY);
      }

      // Metric label
      ctx.fillStyle = '#475569';
      ctx.font = '600 11px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(r.metricLabel, padX + utilColW + 12, y + rowH / 2);

      // Month values (right aligned, fixed tabular feel)
      let cx = padX + utilColW + metricColW;
      ctx.font = fontRegular;
      r.cells.forEach((cellVal, cIdx) => {
        const colW = monthColWidths[cIdx];
        ctx.fillStyle = cellVal === '-' ? '#94a3b8' : r.textColor;
        ctx.textAlign = 'right';
        ctx.fillText(cellVal, cx + colW - 10, y + rowH / 2);
        cx += colW;
      });

      // Row horizontal divider
      if (rowIdx < rowsToDraw.length - 1) {
        ctx.strokeStyle = r.isLastMetricOfUtil ? '#cbd5e1' : '#f1f5f9';
        ctx.beginPath();
        ctx.moveTo(r.isLastMetricOfUtil ? padX : padX + utilColW, y + rowH);
        ctx.lineTo(padX + tableW, y + rowH);
        ctx.stroke();
      }
    });

    // Summary Footer Cards
    const sumTop = tableTop + totalTableH + summaryGap;
    const cardGap = 16;
    const cardW = (tableW - cardGap * 2) / 3;
    const cards = [
      {
        title: 'TOTAL TAGIHAN (YTD)',
        value: formatCurrency(summary.ytd),
        sub: `Total pengeluaran tahun ${targetYear || '-'}`,
        bg: '#f8fafc',
        border: '#e2e8f0',
        titleColor: '#64748b',
        valColor: '#0f172a',
      },
      {
        title: 'RATA-RATA BULANAN',
        value: formatCurrency(summary.avg),
        sub: `Rata-rata dari ${summary.activeMonths} bulan aktif`,
        bg: '#f8fafc',
        border: '#e2e8f0',
        titleColor: '#64748b',
        valColor: '#0f172a',
      },
      {
        title: 'BULAN TERTINGGI',
        value: `${summary.highestMonth}  (${formatCurrency(summary.highestValue)})`,
        sub: 'Tagihan bulanan tertinggi',
        bg: '#fef2f2',
        border: '#fecaca',
        titleColor: '#ef4444',
        valColor: '#dc2626',
      },
    ];

    cards.forEach((c, idx) => {
      const cx = padX + idx * (cardW + cardGap);
      ctx.fillStyle = c.bg;
      ctx.fillRect(cx, sumTop, cardW, summaryH);
      ctx.strokeStyle = c.border;
      ctx.strokeRect(cx, sumTop, cardW, summaryH);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = c.titleColor;
      ctx.font = '700 10px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText(c.title, cx + 16, sumTop + 14);

      ctx.fillStyle = c.valColor;
      ctx.font = '800 18px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText(c.value, cx + 16, sumTop + 32);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 11px "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText(c.sub, cx + 16, sumTop + 58);
    });

    // Trigger PNG Download
    const safeOutlet = displayOutletName.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `DB2_${safeOutlet}_${targetYear || 'ALL'}.png`;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 'image/png');
  };

  // Extract visible known utils vs "Lainnya"
  const otherUtils = availableUtils.filter(u => !MAIN_UTILS.includes(u));
  // Render main utils explicitly so they always appear as checkboxes
  const visibleUtilsToRender = MAIN_UTILS;

  return (
    <div className="w-full mt-8 p-6 bg-white rounded-xl shadow-sm border border-slate-200 font-sans">
      
      {/* SECTION 1: FILTERS */}
      <div className="flex flex-col xl:flex-row justify-between items-start gap-6 border-b border-slate-100 pb-5 mb-4">
        
        {/* Utility Filters */}
        <div>
           <div className="text-[10px] font-bold text-slate-400 tracking-wider mb-3 uppercase">Pilih Utilitas</div>
           <div className="flex flex-wrap items-center gap-3">
             {visibleUtilsToRender.map(util => (
                <label key={util} className="flex items-center gap-2 cursor-pointer bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-full border border-slate-200 transition-colors">
                  <input 
                    type="checkbox" 
                    className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                    checked={selectedUtils.includes(util)}
                    onChange={() => toggleUtil(util)}
                  />
                  <span className="text-xs font-semibold text-slate-700">{util}</span>
                </label>
             ))}
             
             {otherUtils.length > 0 && (
                <div className="relative group">
                   <button className="flex items-center gap-2 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-full border border-slate-200 text-xs font-semibold text-slate-700">
                     Utilitas Lainnya...
                   </button>
                   <div className="absolute left-0 mt-2 w-48 bg-white border border-slate-200 rounded-lg shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-10 p-2">
                     {otherUtils.map(util => (
                        <label key={util} className="flex items-center gap-2 p-2 hover:bg-slate-50 rounded cursor-pointer">
                          <input 
                            type="checkbox" 
                            className="w-4 h-4 text-blue-600 rounded border-slate-300"
                            checked={selectedUtils.includes(util)}
                            onChange={() => toggleUtil(util)}
                          />
                          <span className="text-xs text-slate-700">{util}</span>
                        </label>
                     ))}
                   </div>
                </div>
             )}
           </div>
        </div>

        {/* Metric Filters */}
        <div>
           <div className="text-[10px] font-bold text-slate-400 tracking-wider mb-3 uppercase">Metrik Penilaian</div>
           <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-full border border-slate-200">
                <input type="checkbox" className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500" checked={selectedMetrics.includes('total')} onChange={() => toggleMetric('total')} />
                <span className="text-xs font-semibold text-slate-700">Total (Rp)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-full border border-slate-200">
                <input type="checkbox" className="w-4 h-4 text-emerald-500 rounded focus:ring-emerald-500" checked={selectedMetrics.includes('usage')} onChange={() => toggleMetric('usage')} />
                <span className="text-xs font-semibold text-slate-700">Usage</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-full border border-slate-200">
                <input type="checkbox" className="w-4 h-4 text-amber-500 rounded focus:ring-amber-500" checked={selectedMetrics.includes('tarif')} onChange={() => toggleMetric('tarif')} />
                <span className="text-xs font-semibold text-slate-700">Tarif</span>
              </label>
           </div>
        </div>

      </div>

      {/* SECTION 2: OUTLET HEADER & EXPORT PNG */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-sm font-extrabold tracking-wide shadow-sm">
            <Building2 className="w-4 h-4 text-blue-400" />
            {displayOutletName}
          </span>
          {targetYear && (
            <span className="px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold">
              Tahun {targetYear}
            </span>
          )}
        </div>

        {!loading && !error && rawData.length > 0 && selectedUtils.length > 0 && selectedMetrics.length > 0 && (
          <button
            type="button"
            onClick={handleExportPNG}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
            title="Download tabel matriks sebagai gambar PNG Landscape"
          >
            <Download className="w-3.5 h-3.5" />
            Download PNG (Landscape)
          </button>
        )}
      </div>

      {loading && (
        <div className="flex justify-center items-center h-64 text-blue-500 font-medium">
          <Activity className="animate-pulse mr-3 h-5 w-5" /> Memuat data DB2...
        </div>
      )}

      {error && (
        <div className="p-4 mb-4 text-red-700 bg-red-50 rounded-lg border border-red-200 text-sm">
          <span className="font-bold">Gagal memuat data:</span> {error}
        </div>
      )}

      {!loading && !error && rawData.length === 0 && debugRow && (
        <div className="p-5 mb-8 bg-amber-50 border border-amber-200 rounded-lg">
          <h4 className="font-bold text-amber-800 mb-2">Mode Debugging Aktif</h4>
          <p className="text-sm text-amber-700 mb-4">
            Grafik kosong karena tidak ada data yang cocok dengan Outlet: <b>{selectedOutlets.join(', ')}</b> dan Tahun <b>{targetYear}</b>.
          </p>
          <div className="mb-2 text-sm font-semibold text-amber-800">
            Hasil Uji Coba Tarik 1 Data Acak (Tanpa Filter):
          </div>
          <pre className="bg-amber-100 p-3 rounded text-xs text-amber-900 overflow-x-auto font-mono border border-amber-200">
            Jumlah Data Ditemukan: {debugRow.dataLength}{'\n'}
            Error Supabase: {JSON.stringify(debugRow.error, null, 2)}{'\n'}
            Contoh Data: {JSON.stringify(debugRow.sampleData, null, 2)}
          </pre>
          {debugRow.dataLength === 0 && (
            <p className="text-sm text-red-600 mt-4 font-semibold">
              âš ï¸ Peringatan: Bahkan ketika kita tidak memakai filter apa-apa, Supabase mengembalikan 0 baris data!
              Ini berarti antara tabel &quot;payments&quot; memang benar-benar kosong di database, ATAU Policy RLS &quot;Izinkan Read Payments&quot; Anda memiliki aturan bersyarat (klausa USING) yang diam-diam menyembunyikan datanya dari pengguna anonim.
            </p>
          )}
          {debugRow.dataLength > 0 && (
            <p className="text-sm text-amber-700 mt-4">
              <b>Solusi:</b> Perhatikan bagian <code>&quot;outlet&quot;</code> pada contoh data di atas. Samakan teks tersebut ke dalam menu <b>Master Data -&gt; Nama DB 2</b> agar filternya cocok!
            </p>
          )}
        </div>
      )}

      {!loading && !error && rawData.length > 0 && (
        <>


          {/* SECTION 3: MATRIX DATA TABLE */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-sm mb-8">
            <table className="min-w-full text-[10px] text-left">
              <thead className="text-[10px] text-slate-500 uppercase bg-slate-50 border-b border-slate-200 tracking-wider">
                <tr>
                  <th className="px-2 py-2 font-bold border-r border-slate-200 bg-slate-100">Utilitas</th>
                  <th className="px-2 py-2 font-bold border-r border-slate-200 bg-slate-100">Metrik</th>
                  {monthLabels.map(m => (
                    <th key={m} className="px-1 py-2 font-bold text-center">{m}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {selectedUtils.map((util, index) => (
                  <React.Fragment key={util}>
                    
                    {selectedMetrics.includes('total') && (
                      <tr className="hover:bg-slate-50">
                        <td className="px-2 py-1.5 font-bold text-slate-800 border-r border-slate-100 bg-slate-50/50" rowSpan={selectedMetrics.length}>
                          <div className="flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getUtilColor(util, index) }}></span>
                            {util}
                          </div>
                        </td>
                        <td className="px-2 py-1.5 font-semibold text-slate-600 border-r border-slate-100">Total (Rp)</td>
                        {monthLabels.map((_, i) => {
                          const val = chartData[i][`${util}_total`];
                          return (
                            <td key={i} className="px-1 py-1.5 text-right tabular-nums text-slate-700">
                              {val > 0 ? formatNumber(val) : '-'}
                            </td>
                          );
                        })}
                      </tr>
                    )}

                    {selectedMetrics.includes('usage') && (
                      <tr className="hover:bg-slate-50">
                        {!selectedMetrics.includes('total') && (
                           <td className="px-2 py-1.5 font-bold text-slate-800 border-r border-slate-100 bg-slate-50/50" rowSpan={selectedMetrics.length}>
                            <div className="flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getUtilColor(util, index) }}></span>
                              {util}
                            </div>
                           </td>
                        )}
                        <td className="px-2 py-1.5 font-semibold text-slate-600 border-r border-slate-100">Usage</td>
                        {monthLabels.map((_, i) => {
                          const val = chartData[i][`${util}_usage`];
                          const dispVal = chartData[i][`${util}_usage_display`];
                          return (
                            <td key={i} className="px-1 py-1.5 text-right tabular-nums text-emerald-600 font-medium">
                              {dispVal ? dispVal : (val > 0 ? formatNumber(val) : '-')}
                            </td>
                          );
                        })}
                      </tr>
                    )}

                    {selectedMetrics.includes('tarif') && (
                      <tr className="hover:bg-slate-50">
                        {!selectedMetrics.includes('total') && !selectedMetrics.includes('usage') && (
                           <td className="px-2 py-1.5 font-bold text-slate-800 border-r border-slate-100 bg-slate-50/50" rowSpan={selectedMetrics.length}>
                            <div className="flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getUtilColor(util, index) }}></span>
                              {util}
                            </div>
                           </td>
                        )}
                        <td className="px-2 py-1.5 font-semibold text-slate-600 border-r border-slate-100">Tarif</td>
                        {monthLabels.map((_, i) => {
                          const val = chartData[i][`${util}_tarif`];
                          const dispVal = chartData[i][`${util}_tarif_display`];
                          return (
                            <td key={i} className="px-1 py-1.5 text-right tabular-nums text-amber-600 font-medium">
                              {dispVal ? dispVal : (val > 0 ? formatNumber(val) : '-')}
                            </td>
                          );
                        })}
                      </tr>
                    )}

                  </React.Fragment>
                ))}
                
                {selectedUtils.length === 0 && (
                  <tr>
                    <td colSpan={14} className="px-4 py-8 text-center text-slate-400">
                      Pilih setidaknya satu utilitas untuk melihat data
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* SECTION 4: COMPOSED CHART */}
          <div className="h-[400px] w-full mb-8 relative">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fill: '#64748b', fontSize: 12, fontWeight: 600 }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                
                {selectedMetrics.includes('total') && (
                  <YAxis 
                    yAxisId="left" 
                    orientation="left" 
                    tickFormatter={formatShortRp} 
                    tick={{ fill: '#64748b', fontSize: 11 }} 
                    axisLine={false} 
                    tickLine={false}
                    width={80}
                  />
                )}
                
                {(selectedMetrics.includes('usage') || selectedMetrics.includes('tarif')) && (
                  <YAxis 
                    yAxisId="right" 
                    orientation="right" 
                    tickFormatter={formatNumber}
                    tick={{ fill: '#64748b', fontSize: 11 }} 
                    axisLine={false} 
                    tickLine={false}
                    width={60}
                  />
                )}

                <Tooltip content={<CustomGrafikTooltip />} />
                
                <Legend 
                  verticalAlign="top" 
                  align="right" 
                  wrapperStyle={{ paddingBottom: '10px', fontSize: '10px', fontWeight: 500 }}
                  iconType="circle"
                />

                {/* Render Series per Utility */}
                {selectedUtils.map((util, index) => {
                  const color = getUtilColor(util, index);
                  return (
                    <React.Fragment key={util}>
                      {selectedMetrics.includes('total') && (
                        <Bar 
                          yAxisId="left"
                          dataKey={`${util}_total`} 
                          name={`${util} - Total (Rp)`} 
                          fill={color} 
                          radius={[4, 4, 0, 0]}
                          barSize={32}
                          fillOpacity={0.8}
                        />
                      )}
                      
                      {selectedMetrics.includes('usage') && (
                        <Line 
                          yAxisId="right"
                          type="monotone" 
                          dataKey={`${util}_usage`} 
                          name={`${util} - Usage`}
                          stroke={color} 
                          strokeWidth={2}
                          strokeDasharray="4 4"
                          dot={{ r: 4, fill: color, strokeWidth: 0 }}
                          activeDot={{ r: 6 }}
                        />
                      )}

                      {selectedMetrics.includes('tarif') && (
                        <Line 
                          yAxisId="right"
                          type="stepAfter" 
                          dataKey={`${util}_tarif`} 
                          name={`${util} - Tarif`}
                          stroke={color} 
                          strokeWidth={2}
                          dot={{ r: 4, fill: '#fff', strokeWidth: 2, stroke: color }}
                          activeDot={{ r: 6 }}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {/* SECTION 2: SUMMARY CARDS (MOVED TO BOTTOM) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
            <div className="bg-slate-50 rounded-xl p-5 border border-slate-100 flex flex-col justify-between">
               <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">TOTAL TAGIHAN (YTD)</div>
               <div className="text-2xl font-black text-slate-800">{formatCurrency(summary.ytd)}</div>
               <div className="text-xs text-slate-400 mt-2">Total pengeluaran tahun ini</div>
            </div>
            <div className="bg-slate-50 rounded-xl p-5 border border-slate-100 flex flex-col justify-between">
               <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">RATA-RATA BULANAN</div>
               <div className="text-2xl font-black text-slate-800">{formatCurrency(summary.avg)}</div>
               <div className="text-xs text-slate-400 mt-2">Rata-rata dari {summary.activeMonths} bulan aktif</div>
            </div>
            <div className="bg-red-50 rounded-xl p-5 border border-red-100 flex flex-col justify-between relative overflow-hidden">
               <div className="text-xs font-bold text-red-400 uppercase tracking-wider mb-1">BULAN TERTINGGI</div>
               <div className="text-2xl font-black text-red-600">{summary.highestMonth}</div>
               <div className="text-xs font-semibold text-red-500 mt-2">{formatCurrency(summary.highestValue)}</div>
               <TrendingUp className="absolute -right-4 -bottom-4 w-24 h-24 text-red-100 opacity-50" />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

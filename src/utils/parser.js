export const parseAccountNumber = (accountString) => {
  if (!accountString) return { coa: '', outlet: '', pt: '' };
  
  // Example: "616100-SHI-SHMTA-000"
  const parts = accountString.toString().trim().split('-');
  const rawCoa = (parts[0] || '').trim();
  let coa = rawCoa;
  if (coa.startsWith('6')) {
    coa = coa.substring(0, 5);
  } else if (coa.startsWith('2')) {
    coa = coa.substring(0, 6);
  }
  const pt = (parts[1] || '').trim();
  const outlet = (parts[2] || '').trim();

  return { coa, pt, outlet };
};

export const determineCategory = (coa, reference) => {
  const ref = reference ? reference.toLowerCase() : '';
  
  if (coa.startsWith('61410') || coa.startsWith('20303') || coa.startsWith('61610')) return 'Listrik';
  if (coa.startsWith('61710') || coa.startsWith('20304')) return 'PAM';
  
  if (coa.startsWith('61810') || coa.startsWith('20305')) {
    if (ref.includes('receivings transaction entry')) {
      return null; // Excluded
    }
    return 'Gas';
  }
  
  if (coa.startsWith('63510')) return 'FCU (WATER CHILLER)';
  if (coa.startsWith('62010') || coa.startsWith('20306')) return 'Telp';
  if (coa.startsWith('61910') || coa.startsWith('20307')) return 'Internet';
  
  return null; // Not a utility COA
};

/**
 * Smart numeric parser supporting mixed thousands/decimal separators (., ,):
 * - "2,380,114.00000" -> 2380114
 * - "2.380.114,00000" -> 2380114
 * - "2.380.114"       -> 2380114
 * - "2,380" / "2.380" -> 2380 (3 trailing digits after single separator = thousands)
 * - "0.00000" / "2.5" -> 0 / 2.5
 */
export const parseSmartNumber = (val) => {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;

  let s = String(val).trim();
  if (!s) return 0;

  // Handle accounting negative format: (2,380.00)
  let isNegative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    isNegative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith('-')) {
    isNegative = !isNegative;
    s = s.slice(1).trim();
  }

  // Strip currency symbols, spaces, and non-numeric characters except . and ,
  s = s.replace(/[^0-9.,]/g, '');
  if (!s) return 0;

  const dotCount = (s.match(/\./g) || []).length;
  const commaCount = (s.match(/,/g) || []).length;

  let normalized;
  if (dotCount > 0 && commaCount > 0) {
    // Both separators exist: whichever appears last is the decimal separator
    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    if (lastDot > lastComma) {
      // e.g. "2,380,114.00000" or "1,250.50"
      normalized = s.replace(/,/g, '');
    } else {
      // e.g. "2.380.114,00000" or "1.250,50"
      normalized = s.replace(/\./g, '').replace(/,/g, '.');
    }
  } else if (dotCount > 1 || commaCount > 1) {
    // Same separator appears multiple times -> always thousands separator (e.g. "2.380.114")
    normalized = s.replace(/[.,]/g, '');
  } else if (dotCount === 1 || commaCount === 1) {
    const sep = dotCount === 1 ? '.' : ',';
    const [intPart, decPart] = s.split(sep);
    // 3 trailing digits with non-zero integer prefix -> thousands separator (e.g. "2.380" or "150,000")
    if (decPart.length === 3 && intPart.length > 0 && !/^0+$/.test(intPart)) {
      normalized = intPart + decPart;
    } else {
      normalized = (intPart || '0') + '.' + decPart;
    }
  } else {
    normalized = s;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return 0;
  return isNegative ? -parsed : parsed;
};

const MONTH_NAME_MAP = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  may: 5, mei: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  aug: 8, agu: 8, ags: 8, agustus: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, okt: 10, oktober: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, des: 12, desember: 12, december: 12,
};

/**
 * Normalize transaction date into YYYY-MM-DD, prioritizing DD/MM/YYYY for slash dates
 * (e.g., "01/09/2026" -> "2026-09-01") and handling Excel Date / serial numbers safely.
 */
export const parseTrxDate = (val) => {
  if (val === null || val === undefined || val === '') return '';

  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    // Add 12h to counteract Excel UTC midnight rounding backwards (e.g. 23:59:48)
    const adjusted = new Date(val.getTime() + 12 * 3600 * 1000);
    return `${adjusted.getFullYear()}-${String(adjusted.getMonth() + 1).padStart(2, '0')}-${String(adjusted.getDate()).padStart(2, '0')}`;
  }

  if (typeof val === 'number' && Number.isFinite(val)) {
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (!isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }
  }

  const s = String(val).trim();
  if (!s) return '';

  // 1. YYYY-MM-DD or YYYY/MM/DD (with optional time part)
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\b|T|\s)/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY (with optional time part)
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\b|\s|$)/);
  if (dmyMatch) {
    let p1 = parseInt(dmyMatch[1], 10);
    let p2 = parseInt(dmyMatch[2], 10);
    let year = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
    // Default DD/MM/YYYY; swap only if middle segment exceeds 12 (clearly MM/DD/YYYY)
    let day = p1;
    let month = p2;
    if (p2 > 12 && p1 <= 12) {
      month = p1;
      day = p2;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 3. DD-MMM-YYYY or DD MMM YYYY
  const textMonthMatch = s.match(/^(\d{1,2})[-\s]([A-Za-z]+)[-\s](\d{2,4})/);
  if (textMonthMatch) {
    const day = parseInt(textMonthMatch[1], 10);
    const mNum = MONTH_NAME_MAP[textMonthMatch[2].toLowerCase()];
    const year = textMonthMatch[3].length === 2 ? `20${textMonthMatch[3]}` : textMonthMatch[3];
    if (mNum && day >= 1 && day <= 31) {
      return `${year}-${String(mNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 4. Fallback JS Date parse + 12h shift
  const tempD = new Date(s);
  if (!isNaN(tempD.getTime())) {
    const adjusted = new Date(tempD.getTime() + 12 * 3600 * 1000);
    return `${adjusted.getFullYear()}-${String(adjusted.getMonth() + 1).padStart(2, '0')}-${String(adjusted.getDate()).padStart(2, '0')}`;
  }

  return '';
};

const HEADER_ALIASES = {
  'journal entry': ['journal entry', 'journal_entry', 'journal', 'jurnal', 'no journal', 'no. journal', 'no jurnal', 'no. jurnal', 'journal no'],
  'series': ['series', 'seri'],
  'trx date': ['trx date', 'trx_date', 'trxdate', 'transaction date', 'tgl transaksi', 'tanggal transaksi', 'tgl trx', 'date', 'tanggal'],
  'account number': ['account number', 'account_number', 'account no', 'no akun', 'no. akun', 'kode akun', 'coa', 'account'],
  'account description': ['account description', 'account_description', 'account desc', 'nama akun', 'deskripsi akun', 'description'],
  'debit amount': ['debit amount', 'debit_amount', 'debit', 'debet'],
  'credit amount': ['credit amount', 'credit_amount', 'credit', 'kredit'],
  'reference': ['reference', 'ref', 'keterangan', 'memo'],
  'originating document number': ['originating document number', 'originating_document_number', 'originating doc number', 'originating doc', 'document number', 'doc number', 'no dokumen', 'no. dokumen'],
  'cabang': ['cabang', 'branch', 'outlet'],
};

const normalizeHeaderCell = (cell) =>
  String(cell ?? '').replace(/[\r\n]+/g, ' ').trim().toLowerCase().replace(/\s+/g, ' ');

const matchHeaderMap = (rowArray) => {
  const colMap = {};
  const matchedFields = new Set();

  // Pass 1: exact alias matches first so ambiguous substrings don't steal columns
  rowArray.forEach((cell, idx) => {
    const h = normalizeHeaderCell(cell);
    if (!h) return;
    for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
      if (colMap[canonical] !== undefined) continue;
      if (aliases.includes(h)) {
        colMap[canonical] = idx;
        matchedFields.add(canonical);
        break;
      }
    }
  });

  // Pass 2: partial alias matches for remaining columns
  rowArray.forEach((cell, idx) => {
    const h = normalizeHeaderCell(cell);
    if (!h) return;
    for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
      if (colMap[canonical] !== undefined) continue;
      if (Object.values(colMap).includes(idx)) continue;
      if (aliases.some(alias => alias.length >= 4 && h.includes(alias))) {
        colMap[canonical] = idx;
        matchedFields.add(canonical);
        break;
      }
    }
  });

  return colMap;
};

/**
 * Extract structured row objects from a 2D array (AoA) regardless of header row offset,
 * column order, or extra columns.
 */
export const extractRowsFromMatrix = (matrix) => {
  if (!Array.isArray(matrix) || matrix.length === 0) {
    return { rows: [], headerRowIndex: -1, mappedColumns: [] };
  }

  let headerRowIndex = -1;
  let colMap = {};
  let bestScore = 0;

  const scanLimit = Math.min(100, matrix.length);
  for (let i = 0; i < scanLimit; i++) {
    const row = matrix[i];
    if (!Array.isArray(row) || row.length < 3) continue;
    const candidate = matchHeaderMap(row);
    const hasAccount = candidate['account number'] !== undefined;
    const hasJournalOrDate = candidate['journal entry'] !== undefined || candidate['trx date'] !== undefined;
    const score = Object.keys(candidate).length;
    if (hasAccount && hasJournalOrDate && score > bestScore) {
      bestScore = score;
      headerRowIndex = i;
      colMap = candidate;
      if (score >= 8) break;
    }
  }

  if (headerRowIndex === -1) {
    return { rows: [], headerRowIndex: -1, mappedColumns: [] };
  }

  const getVal = (rowArr, field) => {
    const idx = colMap[field];
    return idx !== undefined ? rowArr[idx] : undefined;
  };

  const rows = [];
  let lastJournal = '';
  let lastDate = '';

  for (let i = headerRowIndex + 1; i < matrix.length; i++) {
    const rowArr = matrix[i];
    if (!Array.isArray(rowArr)) continue;

    const rawAccount = getVal(rowArr, 'account number');
    const rawJournal = getVal(rowArr, 'journal entry');
    const rawDate = getVal(rowArr, 'trx date');

    const journalStr = rawJournal !== undefined && rawJournal !== null ? String(rawJournal).trim() : '';
    const hasDate = rawDate !== undefined && rawDate !== null && String(rawDate).trim() !== '';
    const hasAccount = rawAccount !== undefined && rawAccount !== null && String(rawAccount).trim() !== '';

    if (journalStr) lastJournal = rawJournal;
    if (hasDate) lastDate = rawDate;

    // Skip blank or summary/footer rows that have no account number
    if (!hasAccount) continue;
    const effectiveJournal = journalStr ? rawJournal : lastJournal;
    const effectiveDate = hasDate ? rawDate : lastDate;
    if (!effectiveJournal || !effectiveDate) continue;

    rows.push({
      'journal entry': effectiveJournal,
      'series': getVal(rowArr, 'series') ?? '',
      'trx date': effectiveDate,
      'account number': rawAccount,
      'account description': getVal(rowArr, 'account description') ?? '',
      'debit amount': getVal(rowArr, 'debit amount') ?? 0,
      'credit amount': getVal(rowArr, 'credit amount') ?? 0,
      'reference': getVal(rowArr, 'reference') ?? '',
      'originating document number': getVal(rowArr, 'originating document number') ?? '',
      'cabang': getVal(rowArr, 'cabang') ?? '',
    });
  }

  return {
    rows,
    headerRowIndex,
    mappedColumns: Object.keys(colMap),
  };
};

export const buildUtilityConflictKey = (row) => [
  String(row.journal_entry ?? '').trim(),
  String(row.trx_date ?? '').trim().slice(0, 10),
  String(row.account_number ?? '').trim(),
  Math.round((Number(row.debit_amount) || 0) * 100) / 100,
  Math.round((Number(row.credit_amount) || 0) * 100) / 100,
].join('||');

export const buildUtilityRowSignature = (row) => [
  buildUtilityConflictKey(row),
  String(row.upload_month ?? '').trim().slice(0, 10),
  String(row.outlet_code ?? '').trim(),
  String(row.category ?? '').trim(),
  String(row.series ?? '').trim(),
  String(row.account_description ?? '').trim(),
  String(row.reference ?? '').trim(),
  String(row.originating_document_number ?? '').trim(),
  String(row.cabang ?? '').trim(),
  Boolean(row.is_cabang_differs) ? '1' : '0',
].join('||');

/**
 * Deduplicate parsed utility rows on the database conflict key:
 * (journal_entry, trx_date, account_number, debit_amount, credit_amount).
 */
export const deduplicateUtilityRows = (rows) => {
  const seen = new Map();
  let duplicateCount = 0;

  for (const row of rows) {
    const key = buildUtilityConflictKey(row);

    if (seen.has(key)) {
      duplicateCount++;
    } else {
      seen.set(key, row);
    }
  }

  return {
    uniqueRows: Array.from(seen.values()),
    duplicateCount,
  };
};

/**
 * Compare existing DB rows (for uploaded month+outlet scopes) against fresh deduplicated upload rows.
 * - Identical rows are skipped (0 DB writes).
 * - Changed/new rows are returned in rowsToUpsert.
 * - Rows present in DB within uploaded (upload_month, outlet_code) scopes that are missing
 *   from uploadRows have their IDs returned in idsToDelete.
 */
export const computeSmartSyncDiff = (oldRows = [], uploadRows = []) => {
  const uploadedScopes = new Set(
    uploadRows.map(r => `${String(r.upload_month ?? '').trim().slice(0, 10)}||${String(r.outlet_code ?? '').trim()}`)
  );

  // Map existing rows by scope + conflictKey so duplicate/legacy keys can also be cleaned up safely
  const oldByScopeAndKey = new Map();
  const idsToDelete = [];

  for (const oldRow of oldRows) {
    const scope = `${String(oldRow.upload_month ?? '').trim().slice(0, 10)}||${String(oldRow.outlet_code ?? '').trim()}`;
    if (!uploadedScopes.has(scope)) continue;

    const cKey = buildUtilityConflictKey(oldRow);
    const mapKey = `${scope}||${cKey}`;
    if (!oldByScopeAndKey.has(mapKey)) {
      oldByScopeAndKey.set(mapKey, oldRow);
    } else if (oldRow.id) {
      // Legacy duplicate in DB for same conflict key: mark extra row for cleanup
      idsToDelete.push(oldRow.id);
    }
  }

  const incomingKeysByScope = new Set();
  const rowsToUpsert = [];
  let skippedCount = 0;

  for (const newRow of uploadRows) {
    const scope = `${String(newRow.upload_month ?? '').trim().slice(0, 10)}||${String(newRow.outlet_code ?? '').trim()}`;
    const cKey = buildUtilityConflictKey(newRow);
    const mapKey = `${scope}||${cKey}`;
    incomingKeysByScope.add(mapKey);

    const existing = oldByScopeAndKey.get(mapKey);
    if (existing && buildUtilityRowSignature(existing) === buildUtilityRowSignature(newRow)) {
      skippedCount++;
    } else {
      rowsToUpsert.push(newRow);
    }
  }

  for (const [mapKey, oldRow] of oldByScopeAndKey.entries()) {
    if (!incomingKeysByScope.has(mapKey) && oldRow.id) {
      idsToDelete.push(oldRow.id);
    }
  }

  return {
    idsToDelete,
    rowsToUpsert,
    skippedCount,
    totalScopes: uploadedScopes.size,
  };
};

export const processRawData = (data, uploadMonth, groupCode, isBulk = false, debugCallback = null) => {
  let debugLogs = [];
  let skippedNonUtility = 0;
  let skippedInvalidDateOrJournal = 0;
  
  const mapped = data
    .map((rawRow, index) => {
      // Normalize keys to lowercase and trim spaces
      const row = {};
      Object.keys(rawRow).forEach(key => {
        if (typeof key === 'string') {
          const cleanKey = key.replace(/[\r\n]/g, ' ').trim().toLowerCase().replace(/\s+/g, ' ');
          row[cleanKey] = rawRow[key];
        }
      });

      const journalEntry = (row['journal entry'] ?? row['journal_entry'] ?? row['journal'] ?? '').toString().trim();
      const isTarget = journalEntry === '291547';
      
      if (isTarget) {
        debugLogs.push(`--- MEMBACA BARIS Excel ke-${index + 2} ---`);
        debugLogs.push(`Data Mentah: ${JSON.stringify(rawRow)}`);
      }

      const accountStr = (row['account number'] ?? row['account_number'] ?? row['account'] ?? '').toString().trim();
      const { coa, outlet } = parseAccountNumber(accountStr);
      const category = determineCategory(coa, row['reference']);
      
      if (isTarget) {
        debugLogs.push(`Hasil Parsing Akun: string='${accountStr}', COA='${coa}', Outlet='${outlet}', Kategori='${category}'`);
      }
      
      if (!category) {
        skippedNonUtility++;
        if (isTarget) debugLogs.push(`❌ DITOLAK: Kategori tidak ditemukan (bukan utilitas).`);
        return null; // Ignore if not utility
      }
      
      const rawTrxDate = row['trx date'] ?? row['trx_date'] ?? row['date'];
      const trxDate = parseTrxDate(rawTrxDate);
      
      if (isTarget) {
        debugLogs.push(`Hasil Parsing Tanggal: trxDate='${trxDate}', journalEntry='${journalEntry}'`);
      }
      
      // Prevent Supabase not-null constraints
      if (!trxDate || !journalEntry) {
        skippedInvalidDateOrJournal++;
        if (isTarget) debugLogs.push(`❌ DITOLAK: Tanggal transaksi atau Journal Entry kosong.`);
        return null;
      }

      const cabang = (row['cabang'] ?? '').toString().trim();
      const isCabangDiffers = outlet.toUpperCase() !== cabang.toUpperCase();
      
      // Handle month derivation using string slicing to avoid timezone drift
      let derivedMonth = uploadMonth;
      if (isBulk && /^\d{4}-\d{2}-\d{2}$/.test(trxDate)) {
        derivedMonth = `${trxDate.slice(0, 7)}-01`;
      }
      
      return {
        journal_entry: journalEntry,
        series: (row['series'] ?? '').toString().trim(),
        trx_date: trxDate,
        account_number: accountStr,
        account_description: (row['account description'] ?? row['account_description'] ?? '').toString().trim(),
        debit_amount: parseSmartNumber(row['debit amount'] ?? row['debit_amount'] ?? row['debit']),
        credit_amount: parseSmartNumber(row['credit amount'] ?? row['credit_amount'] ?? row['credit']),
        reference: (row['reference'] ?? '').toString().trim(),
        originating_document_number: (row['originating document number'] ?? row['originating_document_number'] ?? '').toString().trim(),
        cabang: cabang,
        upload_month: derivedMonth, // dynamically assigned if bulk
        category: category,
        outlet_code: outlet,
        is_cabang_differs: isCabangDiffers,
      };
    })
    .filter(Boolean); // Remove nulls

  const { uniqueRows, duplicateCount } = deduplicateUtilityRows(mapped);

  debugLogs.push(
    `Ringkasan Parser: ${data.length} baris mentah -> ${mapped.length} baris utilitas valid ` +
    `(Dilewati non-utilitas: ${skippedNonUtility}, tgl/jurnal invalid: ${skippedInvalidDateOrJournal}, ` +
    `duplikat key digabung: ${duplicateCount}) -> ${uniqueRows.length} baris siap upload.`
  );

  if (debugCallback && debugLogs.length > 0) {
    debugCallback(debugLogs.join('\n'));
  }
  
  return uniqueRows;
};

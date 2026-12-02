import { supabase2 } from '@/lib/supabase2';
import { shiftMonth } from '@/utils/dateFormatter';

export const normalizePeriode = (p) => {
  if (!p) return null;
  const s = String(p).toUpperCase().trim();
  const m4 = s.match(/^(\d{4})-(\d{2})$/);
  if (m4) return `${m4[1]}-${m4[2]}`;

  const monthMap = {
    'JANUARY': 1, 'JANUARI': 1, 'JAN': 1,
    'FEBRUARY': 2, 'FEBRUARI': 2, 'FEB': 2,
    'MARCH': 3, 'MARET': 3, 'MAR': 3,
    'APRIL': 4, 'APR': 4,
    'MAY': 5, 'MEI': 5,
    'JUNE': 6, 'JUNI': 6, 'JUN': 6,
    'JULY': 7, 'JULI': 7, 'JUL': 7,
    'AUGUST': 8, 'AGUSTUS': 8, 'AUGUSTUS': 8, 'AUG': 8, 'AGU': 8,
    'SEPTEMBER': 9, 'SEP': 9,
    'OCTOBER': 10, 'OKTOBER': 10, 'OCT': 10, 'OKT': 10,
    'NOVEMBER': 11, 'NOV': 11,
    'DECEMBER': 12, 'DESEMBER': 12, 'DEC': 12, 'DES': 12,
  };
  const sortedKeys = Object.keys(monthMap).sort((a, b) => b.length - a.length);
  let monthNum = null;
  for (const key of sortedKeys) {
    if (s.includes(key)) {
      monthNum = monthMap[key];
      break;
    }
  }
  if (monthNum !== null) {
    const yM4 = s.match(/\d{4}/);
    if (yM4) return `${yM4[0]}-${String(monthNum).padStart(2, '0')}`;
    const yM2 = s.match(/\b(\d{2})\b/);
    if (yM2) return `20${yM2[1]}-${String(monthNum).padStart(2, '0')}`;
  }
  return null;
};

export const parseNum = (v) => {
  if (v === null || v === undefined) return 0;
  const s = String(v).trim();
  if (!s) return 0;
  const match = s.match(/[.,](\d+)$/);
  if (match) {
    const digits = match[1];
    if (digits.length === 3) return Number(s.replace(/[.,]/g, '')) || 0;
    const mainPart = s.substring(0, s.length - 1 - digits.length).replace(/[.,]/g, '');
    return Number(mainPart + '.' + digits) || 0;
  }
  return Number(s.replace(/[.,]/g, '')) || 0;
};

/**
 * Compute Auto DB2 analysis text for (outlet, category).
 * - Normal mode (isMPlus1 = false): compares targetMonth vs compareMonth (e.g. Nov vs Oct).
 * - M+1 mode (isMPlus1 = true): compares compareMonth vs compareMonth - 1 (e.g. Oct vs Sep).
 * Returns { ok: boolean, text: string }.
 */
export const generateAutoDb2Note = async ({ outlet, category, targetMonth, compareMonth, isMPlus1 = false }) => {
  if (!supabase2) {
    return { ok: false, text: 'Database PIC tidak terhubung.' };
  }
  if (!outlet || !category || !targetMonth || !compareMonth) {
    return { ok: false, text: 'Parameter outlet/periode tidak lengkap.' };
  }

  const effectiveTarget = isMPlus1 ? compareMonth : targetMonth;
  const effectiveCompare = isMPlus1 ? shiftMonth(compareMonth, -1) : compareMonth;
  if (!effectiveTarget || !effectiveCompare) {
    return { ok: false, text: 'Periode pembanding DB2 tidak valid.' };
  }

  const utilsMap = {
    'Listrik': ['UEL', 'PEM.LISTRIK', 'UEL GDG'],
    'PAM': ['UWT'],
    'Gas': ['UGS'],
  };
  const allowedUtils = utilsMap[category] || [];
  if (allowedUtils.length === 0) {
    return { ok: false, text: `Auto DB2 hanya tersedia untuk Listrik, PAM, dan Gas.` };
  }

  const query1 = supabase2
    .from('payments')
    .select('utility, periode, usage, tarif, totalInv, status')
    .eq('outlet', outlet)
    .in('utility', allowedUtils)
    .not('status', 'eq', 'REJECTED')
    .not('status', 'eq', 'CANCELLED')
    .not('status', 'eq', 'VOID');

  const query2 = supabase2
    .from('progress_pajak_detail')
    .select('utilitas, periode_usage, periode, usage, tarif, inv_usage, dpp, ppn')
    .eq('outlet', outlet)
    .in('utilitas', allowedUtils);

  const [res1, res2] = await Promise.all([query1, query2]);
  if (res1.error) throw res1.error;
  if (res2.error) throw res2.error;

  let rows = [];
  if (res1.data) rows = [...res1.data];
  if (res2.data) {
    rows = [
      ...rows,
      ...res2.data.map(r => ({
        utility: r.utilitas,
        periode: r.periode_usage || r.periode,
        usage: r.usage,
        tarif: r.tarif,
        totalInv: (r.inv_usage != null) ? r.inv_usage : ((Number(r.dpp) || 0) + (Number(r.ppn) || 0)),
      })),
    ];
  }

  if (rows.length === 0) {
    return { ok: false, text: `Data ${category} tidak ditemukan di DB2.` };
  }

  const utilsMapData = {};
  for (const row of rows) {
    const norm = normalizePeriode(row.periode);
    if (norm === effectiveTarget || norm === effectiveCompare) {
      if (!utilsMapData[row.utility]) utilsMapData[row.utility] = {};
      if (utilsMapData[row.utility][norm]) {
        const existing = utilsMapData[row.utility][norm];
        existing.usage = parseNum(existing.usage) + parseNum(row.usage);
        existing.totalInv = parseNum(existing.totalInv) + parseNum(row.totalInv);
        existing.tarif = Math.max(parseNum(existing.tarif), parseNum(row.tarif));
      } else {
        utilsMapData[row.utility][norm] = { ...row };
      }
    }
  }

  let bestUtil = null;
  for (const [util, periods] of Object.entries(utilsMapData)) {
    if (periods[effectiveTarget] && periods[effectiveCompare]) {
      const uC = parseNum(periods[effectiveTarget].usage);
      const uP = parseNum(periods[effectiveCompare].usage);
      if (uC > 0 && uP > 0) {
        bestUtil = util;
        break;
      }
      if (!bestUtil) bestUtil = util;
    }
  }

  if (!bestUtil) {
    return {
      ok: false,
      text: isMPlus1
        ? `Data M+1 (${effectiveCompare} vs ${effectiveTarget}) tidak lengkap di DB2.`
        : `Data (${effectiveCompare} vs ${effectiveTarget}) tidak lengkap di DB2.`,
    };
  }

  const targetRow = utilsMapData[bestUtil][effectiveTarget];
  const compareRow = utilsMapData[bestUtil][effectiveCompare];

  const uCur = Math.round(parseNum(targetRow.usage));
  const uPrev = Math.round(parseNum(compareRow.usage));
  const tCur = Math.round(parseNum(targetRow.tarif));
  const tPrev = Math.round(parseNum(compareRow.tarif));
  const totalCur = Math.round(parseNum(targetRow.totalInv));
  const totalPrev = Math.round(parseNum(compareRow.totalInv));

  const diffUsage = Math.abs(uCur - uPrev);
  const diffTarif = Math.abs(tCur - tPrev);
  const diffTotal = Math.abs(totalCur - totalPrev);

  const noteParts = [];
  if (diffUsage > 0) {
    if (uCur > uPrev) {
      noteParts.push(`Usage naik ${diffUsage.toLocaleString('id-ID')} dari ${uPrev.toLocaleString('id-ID')} jadi ${uCur.toLocaleString('id-ID')}`);
    } else {
      noteParts.push(`Usage turun ${diffUsage.toLocaleString('id-ID')} dari ${uPrev.toLocaleString('id-ID')} jadi ${uCur.toLocaleString('id-ID')}`);
    }
  }

  if (diffTarif >= 100) {
    if (tCur > tPrev) {
      noteParts.push(`Tarif Naik ${diffTarif.toLocaleString('id-ID')}`);
    } else if (tCur < tPrev) {
      noteParts.push(`Tarif Turun ${diffTarif.toLocaleString('id-ID')}`);
    }
  }

  let finalNote = noteParts.join(' & ');
  if (finalNote !== '' && diffTotal > 0) {
    finalNote += ` Total Rp ${diffTotal.toLocaleString('id-ID')}`;
  }

  return { ok: true, text: finalNote === '' ? '-' : finalNote };
};

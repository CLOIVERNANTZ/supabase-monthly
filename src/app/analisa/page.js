"use client";

import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { supabase2 } from '@/lib/supabase2';
import { Download, Check, X, MessageSquare, AlertTriangle, Wand2, Copy, ChevronLeft, ChevronRight, FileText, Pencil, Trash2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatUIDate } from '@/utils/dateFormatter';
import { generateAutoDb2Note, normalizePeriode, parseNum } from '@/utils/autoNoteDb2';

export default function AnalisaPage() {
  const [targetMonth, setTargetMonth] = useState('');
  const [compareMonth, setCompareMonth] = useState('');
  const [data, setData] = useState([]);
  const [notes, setNotes] = useState({});
  const [mPlus1Set, setMPlus1Set] = useState(new Set());
  const [blankSet, setBlankSet] = useState(new Set());
  const [loading, setLoading] = useState(false);
  const [urlOutlet, setUrlOutlet] = useState(null);
  const [pics, setPics] = useState([]);
  
  const [analisaView, setAnalisaView] = useState('group'); // 'list' | 'group' | 'pic' | 'spv' | 'copy_wa' | 'tarif'
  const [editingNote, setEditingNote] = useState(null); // { outlet, category, text }
  const [savingNote, setSavingNote] = useState(false);
  const [collapsedOutlets, setCollapsedOutlets] = useState(new Set());
  const [settledDonePersons, setSettledDonePersons] = useState(new Set());
  const [copiedPerson, setCopiedPerson] = useState(null);
  const sortDebounceRef = useRef(null);
  const dbDoneTimersRef = useRef({});
  const latestNotesRef = useRef({});
  useEffect(() => {
    latestNotesRef.current = notes;
  }, [notes]);

  // TARIF tab states (DB2 current - prev comparison)
  const [tarifRows, setTarifRows] = useState([]);
  const [tarifLoading, setTarifLoading] = useState(false);
  const [tarifLoadedFor, setTarifLoadedFor] = useState('');
  const [tarifOnlyChanged, setTarifOnlyChanged] = useState(true);
  const [tarifSearch, setTarifSearch] = useState('');
  const [settledTarifDoneKeys, setSettledTarifDoneKeys] = useState(new Set());
  const [tarifNoteStatus, setTarifNoteStatus] = useState({});
  const tarifSortDebounceRef = useRef(null);
  const tarifDbDoneTimersRef = useRef({});
  const tarifNoteTimersRef = useRef({});
  const tarifPendingNotesRef = useRef({});

  // Drilldown states
  const [showDrilldown, setShowDrilldown] = useState(false);
  const [drilldownData, setDrilldownData] = useState([]);
  const [drilldownOutlet, setDrilldownOutlet] = useState('');
  const [drilldownTarget, setDrilldownTarget] = useState({ outlet: '', category: '', spvName: null });
  const [drillLoading, setDrillLoading] = useState(false);
  const [showDrilldownAnalisa, setShowDrilldownAnalisa] = useState(false);
  const [modalKomentarStatus, setModalKomentarStatus] = useState({});
  const modalKomentarTimersRef = useRef({});
  const modalPendingKomentarRef = useRef({});
  const [availableRawMonths, setAvailableRawMonths] = useState([]);
  const [rawIncludeNextMonth, setRawIncludeNextMonth] = useState(false);
  const [rawCustomMonth, setRawCustomMonth] = useState('');
  const drillRequestIdRef = useRef(0);

  useEffect(() => {
    const now = new Date();
    let currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    let targetD = new Date(now.getFullYear(), now.getMonth(), 1);
    
    if (typeof window !== 'undefined') {
      const savedTarget = localStorage.getItem('preferred_target_month');
      const savedCompare = localStorage.getItem('preferred_compare_month');
      if (savedTarget) currentMonthStr = savedTarget;
      
      const params = new URLSearchParams(window.location.search);
      const outlet = params.get('outlet');
      if (outlet) {
         setUrlOutlet(outlet);
      }
      const monthParam = params.get('month');
      if (monthParam) {
        currentMonthStr = monthParam;
      }
      
      const [y, m] = currentMonthStr.split('-');
      targetD = new Date(parseInt(y), parseInt(m) - 1, 1);
      
      if (savedCompare && !monthParam) {
        // If we have a saved compare month and aren't forcing via URL, use it
        // We'll set it at the end
      }
    }
    
    const prevDate = new Date(targetD.getFullYear(), targetD.getMonth() - 1, 1);
    let prevMonthStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    
    if (typeof window !== 'undefined' && !new URLSearchParams(window.location.search).get('month')) {
      const savedCompare = localStorage.getItem('preferred_compare_month');
      if (savedCompare) prevMonthStr = savedCompare;
    }
    
    setTargetMonth(currentMonthStr);
    setCompareMonth(prevMonthStr);
  }, []);

  useEffect(() => {
    fetchData();
  }, [targetMonth, compareMonth]);

  const fetchData = async () => {
    if (!targetMonth || !compareMonth) return;
    setLoading(true);
    try {
      const formattedTarget = `${targetMonth}-01`;
      const formattedCompare = `${compareMonth}-01`;
      
      const { data: rawTargetData, error: targetError } = await supabase.from('a_utilities_raw').select('*').eq('upload_month', formattedTarget).limit(50000);
      if (targetError) throw targetError;
      
      const { data: rawCompareData, error: compareError } = await supabase.from('a_utilities_raw').select('*').eq('upload_month', formattedCompare).limit(50000);
      if (compareError) throw compareError;
      
      // Fetch Notes, M+1, Blank, Available Raw Periods
      const [notesRes, m1Res, blankRes, periodsRes] = await Promise.all([
        supabase.from('a_utilities_notes').select('*').eq('upload_month', formattedTarget),
        supabase.from('a_utilities_mplus1').select('outlet_code, category').eq('is_active', true),
        supabase.from('a_utilities_master_blank').select('outlet_code, category'),
        supabase.from('a_utilities_periods').select('upload_month'),
      ]);

      if (!periodsRes.error && periodsRes.data) {
        const uniqueMonths = Array.from(
          new Set(
            periodsRes.data
              .map(p => (p.upload_month ? String(p.upload_month).slice(0, 7) : ''))
              .filter(Boolean)
          )
        ).sort((a, b) => b.localeCompare(a));
        setAvailableRawMonths(uniqueMonths);
      }

      if (!notesRes.error && notesRes.data) {
        const notesObj = {};
        const donePersons = new Set();
        const doneTarifKeys = new Set();
        notesRes.data.forEach(n => {
          notesObj[`${n.outlet_code}_${n.category}`] = n.note;
          if (n.outlet_code === '__COPY_WA__' && n.category?.startsWith('COPYWA_DONE_') && n.note === 'DONE') {
            donePersons.add(n.category.replace('COPYWA_DONE_', ''));
          }
          if (n.category?.startsWith('TARIF_') && n.category?.endsWith('_STATUS') && n.note === 'DONE') {
            const utilName = n.category.slice('TARIF_'.length, -'_STATUS'.length);
            doneTarifKeys.add(`${n.outlet_code}_${utilName}`);
          }
        });
        setNotes(notesObj);
        setSettledDonePersons(donePersons);
        setSettledTarifDoneKeys(doneTarifKeys);
      }

      if (!m1Res.error && m1Res.data) {
        setMPlus1Set(new Set(m1Res.data.map(d => `${d.outlet_code}_${d.category}`)));
      }
      if (!blankRes.error && blankRes.data) {
        setBlankSet(new Set(blankRes.data.map(d => `${d.outlet_code}_${d.category}`)));
      }
      
      // Fetch PICs
      let picsData = [];
      if (supabase2) {
        console.log("Fetching PICs from DB2...");
        const { data: usersData, error: usersError } = await supabase2.from('users').select('fullname, accessOutlets').eq('role', 'SPV AP');
        if (usersError) {
          console.error("Error fetching DB2 users:", usersError);
        } else if (usersData) {
          console.log("Fetched DB2 users:", usersData);
          picsData = usersData;
        }
      } else {
        console.warn("supabase2 is null. Check NEXT_PUBLIC_SUPABASE_URL_2 and NEXT_PUBLIC_SUPABASE_ANON_KEY_2 environment variables.");
      }
      setPics(picsData);
      
      processData(rawTargetData || [], rawCompareData || []);
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  };

  const categories = ['Listrik', 'PAM', 'Gas', 'FCU (WATER CHILLER)', 'Telp', 'Internet'];

  const processData = (targetData, compareDataList) => {
    const outlets = [...new Set([...targetData.map(d => d.outlet_code), ...compareDataList.map(d => d.outlet_code)])].sort();
    
    const processed = outlets.map(outlet => {
      const row = { Outlet: outlet };
      categories.forEach(cat => {
        const tAmt = targetData.filter(d => d.outlet_code === outlet && d.category === cat).reduce((sum, d) => sum + d.debit_amount - d.credit_amount, 0);
        const cAmt = compareDataList.filter(d => d.outlet_code === outlet && d.category === cat).reduce((sum, d) => sum + d.debit_amount - d.credit_amount, 0);
        row[cat] = tAmt;
        row[`${cat}_prev`] = cAmt;
        row[`${cat}_diff`] = tAmt - cAmt;
      });
      return row;
    });
    setData(processed);
  };

  const isAlert = (diff, prevAmt) => {
    if (diff > 1000000) return true;
    if (prevAmt > 0 && (diff / prevAmt) > 0.10) return true;
    if (prevAmt > 0 && (diff / prevAmt) < -0.25) return true; // Turun drastis > 25%
    return false;
  };

  const saveNote = async () => {
    if (!editingNote) return;
    setSavingNote(true);
    try {
      const formattedTarget = `${targetMonth}-01`;
      if (!editingNote.text.trim()) {
        await supabase.from('a_utilities_notes').delete().match({ outlet_code: editingNote.outlet, upload_month: formattedTarget, category: editingNote.category });
        const newNotes = { ...notes };
        delete newNotes[`${editingNote.outlet}_${editingNote.category}`];
        setNotes(newNotes);
      } else {
        const { error } = await supabase.from('a_utilities_notes').upsert({
          outlet_code: editingNote.outlet, upload_month: formattedTarget, category: editingNote.category, note: editingNote.text
        }, { onConflict: 'outlet_code,upload_month,category' });
        if (error) throw error;
        setNotes({ ...notes, [`${editingNote.outlet}_${editingNote.category}`]: editingNote.text });
      }
      setEditingNote(null);
    } catch (err) {
      console.error('Error saving note:', err);
      alert('Gagal menyimpan catatan');
    } finally {
      setSavingNote(false);
    }
  };


  const [generatingNote, setGeneratingNote] = useState(false);

  const [modalAutoDb2Loading, setModalAutoDb2Loading] = useState({});
  const [modalAutoDb2Msg, setModalAutoDb2Msg] = useState({});
  const [editingModalAnalisis, setEditingModalAnalisis] = useState(null); // { category, text }
  const [modalAnalisisSaving, setModalAnalisisSaving] = useState({});

  const handleSaveModalAnalisis = async (outlet, category, newText) => {
    if (!outlet || !category || !targetMonth) return;
    const formattedTarget = `${targetMonth}-01`;
    const trimmed = String(newText ?? '').trim();
    setModalAnalisisSaving(prev => ({ ...prev, [category]: true }));
    try {
      if (!trimmed) {
        const { error } = await supabase
          .from('a_utilities_notes')
          .update({ note: '' })
          .match({ outlet_code: outlet, upload_month: formattedTarget, category });
        if (error) throw error;
        setNotes(prev => {
          const next = { ...prev };
          delete next[`${outlet}_${category}`];
          return next;
        });
      } else {
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: outlet, upload_month: formattedTarget, category, note: newText },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
        setNotes(prev => ({ ...prev, [`${outlet}_${category}`]: newText }));
      }
      setModalAutoDb2Msg(prev => ({ ...prev, [category]: '' }));
      setEditingModalAnalisis(prev => (prev?.category === category ? null : prev));
    } catch (err) {
      console.error('Error saving/deleting modal analisis:', err);
      setModalAutoDb2Msg(prev => ({ ...prev, [category]: `Gagal menyimpan analisis: ${err.message}` }));
    } finally {
      setModalAnalisisSaving(prev => ({ ...prev, [category]: false }));
    }
  };

  const handleGenerateAutoNote = async (outlet, category) => {
    if (!supabase2) {
      alert('Database PIC tidak terhubung.');
      return;
    }
    setGeneratingNote(true);
    setEditingNote({ outlet, category, text: 'Memuat data DB2...' });
    try {
      const res = await generateAutoDb2Note({ outlet, category, targetMonth, compareMonth });
      setEditingNote({ outlet, category, text: res.text });
    } catch (err) {
      console.error('Error generating auto note:', err);
      setEditingNote({ outlet, category, text: `Gagal memuat: ${err.message}` });
    }
    setGeneratingNote(false);
  };

  const handleModalAutoDb2 = async (outlet, category) => {
    if (!outlet || !category || !targetMonth || !compareMonth) return;
    setModalAutoDb2Loading(prev => ({ ...prev, [category]: true }));
    setModalAutoDb2Msg(prev => ({ ...prev, [category]: '' }));
    try {
      const res = await generateAutoDb2Note({ outlet, category, targetMonth, compareMonth });
      if (res.ok) {
        const formattedTarget = `${targetMonth}-01`;
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: outlet, upload_month: formattedTarget, category, note: res.text },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
        setNotes(prev => ({ ...prev, [`${outlet}_${category}`]: res.text }));
        setModalAutoDb2Msg(prev => ({ ...prev, [category]: 'ok' }));
        setEditingModalAnalisis(prev => (prev?.category === category ? null : prev));
      } else {
        setModalAutoDb2Msg(prev => ({ ...prev, [category]: res.text }));
      }
    } catch (err) {
      console.error('Error modal Auto DB2:', err);
      setModalAutoDb2Msg(prev => ({ ...prev, [category]: `Gagal: ${err.message}` }));
    } finally {
      setModalAutoDb2Loading(prev => ({ ...prev, [category]: false }));
    }
  };

  const toggleStatus = async (outlet, category) => {
    const catDB = `${category}_STATUS`;
    const statusKey = `${outlet}_${catDB}`;
    const isDone = notes[statusKey] === 'DONE';
    const newStatus = isDone ? '' : 'DONE';
    
    const formattedTarget = `${targetMonth}-01`;
    
    // Optimistic UI update
    const newNotes = { ...notes };
    if (!newStatus) {
      delete newNotes[statusKey];
    } else {
      newNotes[statusKey] = newStatus;
    }
    setNotes(newNotes);
    
    try {
      if (!newStatus) {
        await supabase.from('a_utilities_notes').delete().match({ outlet_code: outlet, upload_month: formattedTarget, category: catDB });
      } else {
        await supabase.from('a_utilities_notes').upsert({
          outlet_code: outlet, upload_month: formattedTarget, category: catDB, note: newStatus
        }, { onConflict: 'outlet_code,upload_month,category' });
      }
    } catch (err) {
      console.error('Error saving status:', err);
      // Revert on error (optional, simple alert for now)
      alert('Gagal mengubah status');
    }
  };

  const persistModalKomentar = async (outlet, period, cat, text) => {
    if (!outlet || !period) return;
    const catDB = `${cat}_KOMENTAR`;
    const trimmed = String(text ?? '').trim();
    setModalKomentarStatus(prev => ({ ...prev, [cat]: 'saving' }));
    try {
      if (!trimmed) {
        const { error } = await supabase
          .from('a_utilities_notes')
          .delete()
          .match({ outlet_code: outlet, upload_month: period, category: catDB });
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: outlet, upload_month: period, category: catDB, note: text },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
      }
      setModalKomentarStatus(prev => ({ ...prev, [cat]: 'saved' }));
    } catch (err) {
      console.error('Error saving modal komentar:', err);
      setModalKomentarStatus(prev => ({ ...prev, [cat]: 'error' }));
    }
  };

  const flushModalPendingKomentar = (cat = null) => {
    const keys = cat ? [cat] : Object.keys(modalPendingKomentarRef.current);
    keys.forEach(k => {
      if (modalKomentarTimersRef.current[k]) {
        clearTimeout(modalKomentarTimersRef.current[k]);
        delete modalKomentarTimersRef.current[k];
      }
      const pending = modalPendingKomentarRef.current[k];
      if (pending) {
        delete modalPendingKomentarRef.current[k];
        persistModalKomentar(pending.outlet, pending.period, k, pending.text);
      }
    });
  };

  const handleModalKomentarChange = (cat, val) => {
    const outlet = drilldownTarget.outlet;
    const period = targetMonth ? `${targetMonth}-01` : '';
    if (!outlet || !period) return;

    const noteKey = `${outlet}_${cat}_KOMENTAR`;
    setNotes(prev => {
      const next = { ...prev };
      if (val) next[noteKey] = val;
      else delete next[noteKey];
      return next;
    });

    modalPendingKomentarRef.current[cat] = { outlet, period, text: val };
    setModalKomentarStatus(prev => ({ ...prev, [cat]: 'saving' }));

    if (modalKomentarTimersRef.current[cat]) {
      clearTimeout(modalKomentarTimersRef.current[cat]);
    }
    modalKomentarTimersRef.current[cat] = setTimeout(() => {
      const pending = modalPendingKomentarRef.current[cat];
      delete modalKomentarTimersRef.current[cat];
      if (pending) {
        delete modalPendingKomentarRef.current[cat];
        persistModalKomentar(pending.outlet, pending.period, cat, pending.text);
      }
    }, 600);
  };

  const nextTargetMonth = useMemo(() => {
    if (!targetMonth) return '';
    const [y, m] = targetMonth.split('-').map(Number);
    if (!y || !m) return '';
    const d = new Date(y, m, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, [targetMonth]);

  const computeDrilldownMonths = (includeNext = rawIncludeNextMonth, customM = rawCustomMonth) => {
    const list = [];
    const addUnique = (m) => {
      if (m && !list.includes(m)) list.push(m);
    };
    addUnique(targetMonth);
    addUnique(compareMonth);
    if (includeNext && nextTargetMonth) addUnique(nextTargetMonth);
    if (customM) addUnique(customM);
    return list.sort((a, b) => b.localeCompare(a));
  };

  const activeRawMonths = useMemo(
    () => computeDrilldownMonths(rawIncludeNextMonth, rawCustomMonth),
    [targetMonth, compareMonth, rawIncludeNextMonth, nextTargetMonth, rawCustomMonth]
  );

  const fetchDrilldownRaw = async (outletCode, category, includeNext = rawIncludeNextMonth, customM = rawCustomMonth) => {
    const reqId = ++drillRequestIdRef.current;
    setDrillLoading(true);
    try {
      const monthKeys = computeDrilldownMonths(includeNext, customM);
      const months = monthKeys.map(m => `${m}-01`);
      const { data: rawData, error } = await supabase.from('a_utilities_raw')
        .select('*')
        .eq('outlet_code', outletCode)
        .eq('category', category)
        .in('upload_month', months)
        .order('upload_month', { ascending: false })
        .order('trx_date', { ascending: false });

      if (error) throw error;
      if (reqId === drillRequestIdRef.current) {
        setDrilldownData(rawData || []);
      }
    } catch (err) {
      console.error('Drilldown error:', err);
    } finally {
      if (reqId === drillRequestIdRef.current) {
        setDrillLoading(false);
      }
    }
  };

  const handleToggleRawNextMonth = () => {
    const nextVal = !rawIncludeNextMonth;
    setRawIncludeNextMonth(nextVal);
    if (showDrilldown && drilldownTarget.outlet && drilldownTarget.category) {
      fetchDrilldownRaw(drilldownTarget.outlet, drilldownTarget.category, nextVal, rawCustomMonth);
    }
  };

  const handleRawCustomMonthChange = (newCustom) => {
    setRawCustomMonth(newCustom);
    if (showDrilldown && drilldownTarget.outlet && drilldownTarget.category) {
      fetchDrilldownRaw(drilldownTarget.outlet, drilldownTarget.category, rawIncludeNextMonth, newCustom);
    }
  };

  const handleAnomalyClick = async (outletCode, category, spvName = null) => {
    flushModalPendingKomentar();
    setModalKomentarStatus({});
    setModalAutoDb2Msg({});
    setEditingModalAnalisis(null);
    setDrilldownTarget({ outlet: outletCode, category, spvName });
    setDrilldownOutlet(`${outletCode} - ${category}`);
    setShowDrilldown(true);
    await fetchDrilldownRaw(outletCode, category, rawIncludeNextMonth, rawCustomMonth);
  };

  const anomalies = useMemo(() => {
    const list = [];
    data.forEach(row => {
      if (urlOutlet && row.Outlet !== urlOutlet) return;
      categories.forEach(cat => {
        const diff = row[`${cat}_diff`] || 0;
        const prev = row[`${cat}_prev`] || 0;
        const current = row[cat] || 0;
        if (isAlert(diff, prev)) {
          list.push({ outlet: row.Outlet, category: cat, current, prev, diff, pct: prev > 0 ? (diff / prev) * 100 : (diff > 0 ? 100 : 0) });
        }
      });
    });
    return list;
  }, [data]);
  
  const groupedAnomalies = useMemo(() => {
    const groups = {};
    anomalies.forEach(a => {
      if (!groups[a.outlet]) groups[a.outlet] = [];
      groups[a.outlet].push(a);
    });
    return Object.entries(groups).map(([outlet, items]) => ({ outlet, items }));
  }, [anomalies]);
  
  const groupedByPic = useMemo(() => {
    if (analisaView !== 'pic') return [];
    
    const outletAnomalies = {};
    groupedAnomalies.forEach(g => outletAnomalies[g.outlet.trim().toUpperCase()] = g.items);
    
    console.log("=== DEBUG PIC MAPPING ===");
    console.log("1. Total PICs:", pics.length);
    console.log("2. Anomalies Available for Outlets:", Object.keys(outletAnomalies));

    const picGroups = pics.map(pic => {
      let assignedOutlets = [];
      try {
        assignedOutlets = typeof pic.accessOutlets === 'string' ? JSON.parse(pic.accessOutlets) : pic.accessOutlets;
      } catch (e) { assignedOutlets = []; }
      
      const items = [];
      (assignedOutlets || []).forEach(o => {
        const outCode = o.trim().toUpperCase();
        if (outletAnomalies[outCode]) {
          items.push({ outlet: outCode, anomalies: outletAnomalies[outCode] });
        }
      });
      
      return {
        picName: pic.fullname,
        items: items
      };
    }).filter(g => g.items.length > 0);
    
    // Find unmapped outlets
    const allMappedOutlets = new Set();
    pics.forEach(pic => {
      let assigned = [];
      try { assigned = typeof pic.accessOutlets === 'string' ? JSON.parse(pic.accessOutlets) : pic.accessOutlets; } catch(e){}
      (assigned || []).forEach(o => allMappedOutlets.add(o.trim().toUpperCase()));
    });
    
    const unmappedItems = [];
    groupedAnomalies.forEach(g => {
      if (!allMappedOutlets.has(g.outlet.trim().toUpperCase())) {
        unmappedItems.push({ outlet: g.outlet, anomalies: g.items });
      }
    });
    
    if (unmappedItems.length > 0) {
      picGroups.push({
        picName: 'Tidak Ada PIC',
        items: unmappedItems
      });
    }
    
    // Sort items inside each picGroup: "Done" at the bottom
    picGroups.forEach(group => {
      group.items.sort((a, b) => {
        const aDone = notes[`${a.outlet}_SUMMARY_STATUS`] === 'DONE';
        const bDone = notes[`${b.outlet}_SUMMARY_STATUS`] === 'DONE';
        if (aDone && !bDone) return 1;
        if (!aDone && bDone) return -1;
        return a.outlet.localeCompare(b.outlet);
      });
    });
    
    return picGroups;
  }, [groupedAnomalies, pics, notes, analisaView]);

  // Grouped by SPV: always computed, includes both anomaly outlets AND blank/empty outlets
  const groupedBySpv = useMemo(() => {
    const outletAnomalies = {};
    groupedAnomalies.forEach(g => outletAnomalies[g.outlet.trim().toUpperCase()] = g.items);

    // Outlets with blank/missing data = in data but has a category with 0 or missing current value
    const blankOutlets = new Set();
    data.forEach(row => {
      if (urlOutlet && row.Outlet !== urlOutlet) return;
      const hasSomeData = categories.some(cat => (row[cat] || 0) > 0);
      if (!hasSomeData) { blankOutlets.add(row.Outlet.trim().toUpperCase()); return; }
      categories.forEach(cat => {
        if ((row[`${cat}_prev`] || 0) > 0 && (row[cat] || 0) === 0) {
          blankOutlets.add(row.Outlet.trim().toUpperCase());
        }
      });
    });

    const allMappedOutlets = new Set();
    const spvGroups = pics.map(pic => {
      let assignedOutlets = [];
      try { assignedOutlets = typeof pic.accessOutlets === 'string' ? JSON.parse(pic.accessOutlets) : pic.accessOutlets; } catch(e){}
      (assignedOutlets || []).forEach(o => allMappedOutlets.add(o.trim().toUpperCase()));

      const anomalyItems = [];
      const blankItems = [];
      (assignedOutlets || []).forEach(o => {
        const outCode = o.trim().toUpperCase();
        if (outletAnomalies[outCode]) anomalyItems.push({ outlet: outCode, anomalies: outletAnomalies[outCode] });
        else if (blankOutlets.has(outCode)) blankItems.push({ outlet: outCode });
      });

      // Sort: OPEN first, DONE last
      anomalyItems.sort((a, b) => {
        const aDone = notes[`${a.outlet}_SUMMARY_STATUS`] === 'DONE';
        const bDone = notes[`${b.outlet}_SUMMARY_STATUS`] === 'DONE';
        if (aDone && !bDone) return 1;
        if (!aDone && bDone) return -1;
        return a.outlet.localeCompare(b.outlet);
      });

      return { picName: pic.fullname, anomalyItems, blankItems };
    }).filter(g => g.anomalyItems.length > 0 || g.blankItems.length > 0);

    // Unmapped outlets with anomalies
    const unmappedAnomalies = [];
    const unmappedBlanks = [];
    groupedAnomalies.forEach(g => {
      if (!allMappedOutlets.has(g.outlet.trim().toUpperCase())) unmappedAnomalies.push({ outlet: g.outlet, anomalies: g.items });
    });
    blankOutlets.forEach(o => {
      if (!allMappedOutlets.has(o)) unmappedBlanks.push({ outlet: o });
    });
    if (unmappedAnomalies.length > 0 || unmappedBlanks.length > 0) {
      spvGroups.push({ picName: 'Tidak Ada PIC', anomalyItems: unmappedAnomalies, blankItems: unmappedBlanks });
    }

    return spvGroups;
  }, [groupedAnomalies, pics, notes, data, urlOutlet]);

  const toggleCollapse = (key) => {
    setCollapsedOutlets(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // ---------- Copy WA Tab Logic ----------
  const EXTRA_PICS = ['PIC 1', 'PIC 2', 'PIC 3'];

  const outletDefaultSpvMap = useMemo(() => {
    const map = {};
    pics.forEach(pic => {
      let assigned = [];
      try {
        assigned = typeof pic.accessOutlets === 'string' ? JSON.parse(pic.accessOutlets) : pic.accessOutlets;
      } catch (e) { assigned = []; }
      (assigned || []).forEach(o => {
        if (o) map[String(o).trim().toUpperCase()] = pic.fullname;
      });
    });
    return map;
  }, [pics]);

  const spvDropdownNames = useMemo(() => {
    const names = new Set(pics.map(p => p.fullname).filter(Boolean));
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [pics]);

  const copyWaGroups = useMemo(() => {
    // Collect every utility comment (*_KOMENTAR) and route per-utility PIC (or fallback to outlet PIC -> default SPV)
    const personOutletMap = {}; // { [person]: { [outletCode]: { outlet, defaultSpv, outletWaPic, items: [] } } }
    Object.entries(notes).forEach(([key, val]) => {
      if (!val || !String(val).trim()) return;
      if (!key.endsWith('_KOMENTAR')) return;
      const withoutSuffix = key.slice(0, -'_KOMENTAR'.length);
      const matchedCat = categories.find(c => withoutSuffix.endsWith(`_${c}`));
      if (!matchedCat) return;
      const outletCode = withoutSuffix.slice(0, -(matchedCat.length + 1));
      if (!outletCode || outletCode === '__COPY_WA__') return;
      if (urlOutlet && outletCode !== urlOutlet) return;

      const defaultSpv = outletDefaultSpvMap[outletCode.trim().toUpperCase()] || 'Tanpa PIC';
      const outletWaPic = notes[`${outletCode}_WA_PIC`] || defaultSpv;
      const utilWaPicOverride = notes[`${outletCode}_${matchedCat}_WA_PIC`] || '';
      const targetPic = utilWaPicOverride || outletWaPic;

      if (!personOutletMap[targetPic]) personOutletMap[targetPic] = {};
      if (!personOutletMap[targetPic][outletCode]) {
        personOutletMap[targetPic][outletCode] = {
          outlet: outletCode,
          defaultSpv,
          targetPic: outletWaPic,
          items: [],
        };
      }

      personOutletMap[targetPic][outletCode].items.push({
        category: matchedCat,
        komentar: String(val).trim(),
        utilWaPicOverride,
        effectivePic: targetPic,
        status: mPlus1Set.has(`${outletCode}_${matchedCat}`)
          ? 'M+1'
          : blankSet.has(`${outletCode}_${matchedCat}`)
            ? 'Blank'
            : 'normal',
      });
    });

    // Sort utility items per outlet & outlets alphabetically inside each person group
    const groups = Object.entries(personOutletMap).map(([person, outletsObj]) => {
      const outlets = Object.values(outletsObj).map(o => ({
        ...o,
        items: o.items.sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category)),
      }));
      outlets.sort((a, b) => a.outlet.localeCompare(b.outlet));
      const isDone = notes[`__COPY_WA___COPYWA_DONE_${person}`] === 'DONE';
      const isSettledDone = settledDonePersons.has(person);
      return { person, outlets, isDone, isSettledDone };
    });

    groups.sort((a, b) => {
      if (a.isSettledDone !== b.isSettledDone) return a.isSettledDone ? 1 : -1;
      return a.person.localeCompare(b.person);
    });

    return groups;
  }, [notes, outletDefaultSpvMap, mPlus1Set, blankSet, settledDonePersons, urlOutlet]);

  const handleToggleCopyWaDone = (person) => {
    const statusKey = `__COPY_WA___COPYWA_DONE_${person}`;
    const catDB = `COPYWA_DONE_${person}`;
    const currentlyDone = notes[statusKey] === 'DONE';
    const nextDone = !currentlyDone;
    const formattedTarget = `${targetMonth}-01`;

    // 1. Immediate visual feedback (slide toggle + gray card) without jumping order immediately
    setNotes(prev => {
      const next = { ...prev };
      if (nextDone) next[statusKey] = 'DONE';
      else delete next[statusKey];
      return next;
    });

    // 2. Debounce moving DONE cards to bottom so rapid clicks never collide in UI
    if (sortDebounceRef.current) clearTimeout(sortDebounceRef.current);
    sortDebounceRef.current = setTimeout(() => {
      const latest = latestNotesRef.current;
      const doneSet = new Set();
      Object.entries(latest).forEach(([k, v]) => {
        if (k.startsWith('__COPY_WA___COPYWA_DONE_') && v === 'DONE') {
          doneSet.add(k.replace('__COPY_WA___COPYWA_DONE_', ''));
        }
      });
      setSettledDonePersons(doneSet);
    }, 900);

    // 3. Debounce DB write per person to prevent racing requests
    if (dbDoneTimersRef.current[person]) clearTimeout(dbDoneTimersRef.current[person]);
    dbDoneTimersRef.current[person] = setTimeout(async () => {
      delete dbDoneTimersRef.current[person];
      try {
        if (!nextDone) {
          await supabase
            .from('a_utilities_notes')
            .delete()
            .match({ outlet_code: '__COPY_WA__', upload_month: formattedTarget, category: catDB });
        } else {
          await supabase
            .from('a_utilities_notes')
            .upsert(
              { outlet_code: '__COPY_WA__', upload_month: formattedTarget, category: catDB, note: 'DONE' },
              { onConflict: 'outlet_code,upload_month,category' }
            );
        }
      } catch (err) {
        console.error('Error saving Copy WA Done status:', err);
      }
    }, 400);
  };

  const handleChangeWaPicInAnalisa = async (outletCode, newPic, defaultSpv) => {
    const formattedTarget = `${targetMonth}-01`;
    const key = `${outletCode}_WA_PIC`;

    setNotes(prev => {
      const next = { ...prev };
      if (!newPic || newPic === defaultSpv) delete next[key];
      else next[key] = newPic;
      return next;
    });

    try {
      if (!newPic || newPic === defaultSpv) {
        await supabase
          .from('a_utilities_notes')
          .delete()
          .match({ outlet_code: outletCode, upload_month: formattedTarget, category: 'WA_PIC' });
      } else {
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: outletCode, upload_month: formattedTarget, category: 'WA_PIC', note: newPic },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
      }
    } catch (err) {
      console.error('Error updating WA PIC:', err);
    }
  };

  const handleChangeUtilWaPicInAnalisa = async (outletCode, category, newPic) => {
    const formattedTarget = `${targetMonth}-01`;
    const key = `${outletCode}_${category}_WA_PIC`;
    const catDB = `${category}_WA_PIC`;

    setNotes(prev => {
      const next = { ...prev };
      if (!newPic) delete next[key];
      else next[key] = newPic;
      return next;
    });

    try {
      if (!newPic) {
        await supabase
          .from('a_utilities_notes')
          .delete()
          .match({ outlet_code: outletCode, upload_month: formattedTarget, category: catDB });
      } else {
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: outletCode, upload_month: formattedTarget, category: catDB, note: newPic },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
      }
    } catch (err) {
      console.error('Error updating utility WA PIC:', err);
    }
  };

  const handleCopyWaForPerson = async (group) => {
    const formattedPeriod = targetMonth ? formatUIDate(`${targetMonth}-01`) : '';
    const lines = [
      `Halo *${group.person}*, berikut catatan utilitas periode *${formattedPeriod}*:`,
      '',
    ];

    group.outlets.forEach(o => {
      lines.push(`*${o.outlet}*`);
      o.items.forEach(it => {
        const statusSuffix = it.status && it.status !== 'normal' ? ` (${it.status})` : '';
        lines.push(`• *${it.category}*${statusSuffix}: ${it.komentar}`);
      });
      lines.push('');
    });

    const text = lines.join('\n').trim();
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPerson(group.person);
      setTimeout(() => {
        setCopiedPerson(prev => (prev === group.person ? null : prev));
      }, 2000);
    } catch (err) {
      console.error('Clipboard copy failed:', err);
      alert('Gagal menyalin ke clipboard.');
    }
  };

  // Ordered navigation list for Drilldown Modal Prev / Next
  const drilldownNavList = useMemo(() => {
    if (analisaView === 'spv') {
      const list = [];
      const targetSpvGroups = drilldownTarget.spvName
        ? groupedBySpv.filter(g => g.picName === drilldownTarget.spvName)
        : groupedBySpv;
      targetSpvGroups.forEach(spvGroup => {
        spvGroup.anomalyItems.forEach(item => {
          item.anomalies.forEach(a => {
            list.push({ outlet: item.outlet, category: a.category, spv: spvGroup.picName });
          });
        });
      });
      return list;
    }

    // Group by Outlet / List Baris: per baris sesuai urutan outlet di analisa
    const list = [];
    groupedAnomalies.forEach(group => {
      group.items.forEach(a => {
        list.push({
          outlet: group.outlet,
          category: a.category,
          spv: null,
        });
      });
    });
    return list;
  }, [analisaView, groupedBySpv, groupedAnomalies, drilldownTarget.spvName]);

  const currentDrillIndex = useMemo(() => {
    if (!drilldownTarget.outlet || !drilldownTarget.category) return -1;
    return drilldownNavList.findIndex(
      x => x.outlet === drilldownTarget.outlet && x.category === drilldownTarget.category
    );
  }, [drilldownNavList, drilldownTarget]);

  const handleDrillPrev = () => {
    if (currentDrillIndex > 0) {
      const prevItem = drilldownNavList[currentDrillIndex - 1];
      handleAnomalyClick(prevItem.outlet, prevItem.category, prevItem.spv);
    }
  };

  const handleDrillNext = () => {
    if (currentDrillIndex >= 0 && currentDrillIndex < drilldownNavList.length - 1) {
      const nextItem = drilldownNavList[currentDrillIndex + 1];
      handleAnomalyClick(nextItem.outlet, nextItem.category, nextItem.spv);
    }
  };

  // Build Status & Analisa items for the active drilldown outlet
  const drilldownAnalisaItems = useMemo(() => {
    const outlet = drilldownTarget.outlet;
    if (!outlet) return [];

    const rowData = data.find(r => r.Outlet === outlet) || {};
    const primaryCats = ['Listrik', 'PAM'];
    const extraCats = ['Gas', 'FCU (WATER CHILLER)', 'Telp', 'Internet'];

    const buildItem = (cat) => {
      const isM1 = mPlus1Set.has(`${outlet}_${cat}`);
      const isBlank = blankSet.has(`${outlet}_${cat}`);
      const analisis = notes[`${outlet}_${cat}`] || '';
      const komentar = notes[`${outlet}_${cat}_KOMENTAR`] || '';
      const current = rowData[cat] || 0;
      const prev = rowData[`${cat}_prev`] || 0;
      const diff = rowData[`${cat}_diff`] ?? (current - prev);
      const pct = prev > 0 ? (diff / prev) * 100 : (diff > 0 ? 100 : 0);
      const hasData = current > 0 || prev > 0;

      let status = '';
      if (isM1) status = 'M+1';
      else if (isBlank) status = 'Blank';
      else if (hasData || analisis || komentar) status = 'normal';

      return {
        category: cat,
        status,
        analisis,
        komentar,
        current,
        prev,
        diff,
        pct,
        doneStatus: notes[`${outlet}_${cat}_STATUS`] === 'DONE',
        hasAnyInfo: isM1 || isBlank || hasData || Boolean(analisis) || Boolean(komentar),
      };
    };

    const items = primaryCats.map(buildItem);
    extraCats.forEach(cat => {
      const item = buildItem(cat);
      if (item.hasAnyInfo) items.push(item);
    });

    return items;
  }, [drilldownTarget.outlet, data, mPlus1Set, blankSet, notes]);

  // ---------- TARIF Tab Logic (Fetch paginated DB2 & compare current - prev) ----------
  useEffect(() => {
    if (analisaView !== 'tarif' || !targetMonth || !compareMonth || !supabase2) return;
    const periodKey = `${targetMonth}_${compareMonth}`;
    if (tarifLoadedFor === periodKey) return;

    let cancelled = false;
    const fetchAllPaginated = async (buildQuery) => {
      const all = [];
      const pageSize = 1000;
      let from = 0;
      while (true) {
        const { data: batch, error } = await buildQuery().range(from, from + pageSize - 1);
        if (error) throw error;
        const rows = batch || [];
        all.push(...rows);
        if (rows.length < pageSize) break;
        from += pageSize;
      }
      return all;
    };

    const loadTarifData = async () => {
      setTarifLoading(true);
      try {
        const years = [...new Set([targetMonth.slice(0, 4), compareMonth.slice(0, 4)])];
        const pajakOr = years.flatMap(y => [
          `periode.ilike.%${y}%`,
          `periode.ilike.%${y.slice(-2)}%`,
          `periode_usage.ilike.%${y}%`,
          `periode_usage.ilike.%${y.slice(-2)}%`,
        ]).join(',');
        const pmtOr = years.flatMap(y => [
          `periode.ilike.%${y}%`,
          `periode.ilike.%${y.slice(-2)}%`,
        ]).join(',');

        const [pajakAll, pmtAll, masterRes] = await Promise.all([
          fetchAllPaginated(() =>
            supabase2
              .from('progress_pajak_detail')
              .select('outlet, utilitas, no_invoice, usage, tarif, periode, periode_usage, split_inv, split_tarif')
              .or(pajakOr)
          ),
          fetchAllPaginated(() =>
            supabase2
              .from('payments')
              .select('outlet, utility, noInv, usage, tarif, periode, status, split_inv, split_tarif')
              .or(pmtOr)
          ),
          supabase.from('a_master_outlet').select('outlet_code, mapping_db2'),
        ]);

        if (cancelled) return;

        // Map DB2 outlet -> DB1 outlet_code if mapping_db2 is configured
        const db2ToDb1 = {};
        (masterRes.data || []).forEach(m => {
          if (m.mapping_db2 && m.outlet_code) {
            db2ToDb1[String(m.mapping_db2).trim().toUpperCase()] = m.outlet_code;
          }
        });

        const validPayments = (pmtAll || []).filter(r =>
          r.status !== 'REJECTED' && r.status !== 'VOID' && r.status !== 'CANCELLED'
        );

        const paymentsByInv = {};
        const splitPaymentsByInv = {};
        validPayments.forEach(row => {
          if (!row.noInv) return;
          const invKey = String(row.noInv).trim().toUpperCase();
          const utilKey = row.utility ? String(row.utility).trim().toUpperCase() : '';
          if (utilKey) paymentsByInv[`${invKey}_${utilKey}`] = row;
          if (!paymentsByInv[invKey]) paymentsByInv[invKey] = row;

          if (row.status && String(row.status).trim().toUpperCase().startsWith('SPLIT')) {
            if (utilKey) splitPaymentsByInv[`${invKey}_${utilKey}`] = row;
            if (!splitPaymentsByInv[invKey]) splitPaymentsByInv[invKey] = row;
          }
        });

        const pajakInvSet = new Set();
        const combinedRows = [];

        (pajakAll || []).forEach(row => {
          const noInvKey = row.no_invoice ? String(row.no_invoice).trim().toUpperCase() : null;
          const utilKey = row.utilitas ? String(row.utilitas).trim().toUpperCase() : '';
          const periodeEff = (row.periode_usage && String(row.periode_usage).trim() !== '')
            ? String(row.periode_usage).trim()
            : (row.periode ? String(row.periode).trim() : '');
          const normPeriod = normalizePeriode(periodeEff);
          if (noInvKey) pajakInvSet.add(noInvKey);
          if (normPeriod !== targetMonth && normPeriod !== compareMonth) return;

          const db2Out = String(row.outlet || '').trim();
          const outletCode = db2ToDb1[db2Out.toUpperCase()] || db2Out;
          if (!outletCode || !row.utilitas) return;

          const pajakSplitInv = Number(row.split_inv);
          if (row.split_inv != null && !isNaN(pajakSplitInv) && pajakSplitInv !== 0) {
            const pSplitT = parseNum(row.split_tarif);
            const matchSplit = (noInvKey && utilKey ? splitPaymentsByInv[`${noInvKey}_${utilKey}`] : null)
              || (noInvKey ? splitPaymentsByInv[noInvKey] : null);
            const pmtSplitT = matchSplit ? parseNum(matchSplit.split_tarif) : 0;
            const splitLabel = pmtSplitT > 0 ? `${pSplitT.toLocaleString('id-ID')} | ${pmtSplitT.toLocaleString('id-ID')}` : null;
            combinedRows.push({ outlet: outletCode, utility: row.utilitas, normPeriod, tarif: pSplitT, splitLabel });
            return;
          }

          let usageVal = parseNum(row.usage);
          let tarifVal = parseNum(row.tarif);
          if (usageVal === 0 && tarifVal === 0 && noInvKey) {
            const pRow = (utilKey ? paymentsByInv[`${noInvKey}_${utilKey}`] : null) || paymentsByInv[noInvKey];
            if (pRow) tarifVal = parseNum(pRow.tarif);
          }
          combinedRows.push({ outlet: outletCode, utility: row.utilitas, normPeriod, tarif: tarifVal, splitLabel: null });
        });

        validPayments.forEach(row => {
          if (row.status && String(row.status).trim().toUpperCase().startsWith('SPLIT')) return;
          const invKey = row.noInv ? String(row.noInv).trim().toUpperCase() : null;
          if (invKey && pajakInvSet.has(invKey)) return;
          const normPeriod = normalizePeriode(row.periode);
          if (normPeriod !== targetMonth && normPeriod !== compareMonth) return;

          const db2Out = String(row.outlet || '').trim();
          const outletCode = db2ToDb1[db2Out.toUpperCase()] || db2Out;
          if (!outletCode || !row.utility) return;

          combinedRows.push({ outlet: outletCode, utility: row.utility, normPeriod, tarif: parseNum(row.tarif), splitLabel: null });
        });

        // Aggregate per (outlet, utility) for current & prev month
        const pairMap = {};
        combinedRows.forEach(r => {
          const key = `${r.outlet}_${r.utility}`;
          if (!pairMap[key]) {
            pairMap[key] = {
              key,
              outlet: r.outlet,
              utility: r.utility,
              tarifCur: 0,
              tarifPrev: 0,
              hasCur: false,
              hasPrev: false,
              splitCur: null,
              splitPrev: null,
            };
          }
          const entry = pairMap[key];
          if (r.normPeriod === targetMonth) {
            entry.hasCur = true;
            if (r.tarif > entry.tarifCur) entry.tarifCur = r.tarif;
            if (r.splitLabel) entry.splitCur = r.splitLabel;
          } else if (r.normPeriod === compareMonth) {
            entry.hasPrev = true;
            if (r.tarif > entry.tarifPrev) entry.tarifPrev = r.tarif;
            if (r.splitLabel) entry.splitPrev = r.splitLabel;
          }
        });

        const list = Object.values(pairMap)
          .filter(e => e.tarifCur > 0 || e.tarifPrev > 0)
          .map(e => ({
            ...e,
            diff: e.tarifCur - e.tarifPrev,
          }));

        setTarifRows(list);
        setTarifLoadedFor(periodKey);
      } catch (err) {
        console.error('Error loading TARIF data from DB2:', err);
      } finally {
        if (!cancelled) setTarifLoading(false);
      }
    };

    loadTarifData();
    return () => { cancelled = true; };
  }, [analisaView, targetMonth, compareMonth, tarifLoadedFor]);

  const sortedTarifRows = useMemo(() => {
    const q = tarifSearch.trim().toLowerCase();
    const filtered = tarifRows.filter(r => {
      if (urlOutlet && r.outlet !== urlOutlet) return false;
      if (tarifOnlyChanged && Math.abs(r.diff) < 0.01) return false;
      if (q && !r.outlet.toLowerCase().includes(q) && !r.utility.toLowerCase().includes(q)) return false;
      return true;
    });

    return filtered
      .map(r => ({
        ...r,
        isDone: notes[`${r.outlet}_TARIF_${r.utility}_STATUS`] === 'DONE',
        isSettledDone: settledTarifDoneKeys.has(r.key),
        catatan: notes[`${r.outlet}_TARIF_${r.utility}`] || '',
      }))
      .sort((a, b) => {
        if (a.isSettledDone !== b.isSettledDone) return a.isSettledDone ? 1 : -1;
        const absA = Math.abs(a.diff);
        const absB = Math.abs(b.diff);
        if ((absA > 0) !== (absB > 0)) return absA > 0 ? -1 : 1;
        if (a.outlet !== b.outlet) return a.outlet.localeCompare(b.outlet);
        return a.utility.localeCompare(b.utility);
      });
  }, [tarifRows, urlOutlet, tarifOnlyChanged, tarifSearch, notes, settledTarifDoneKeys]);

  const handleToggleTarifDone = (row) => {
    const statusKey = `${row.outlet}_TARIF_${row.utility}_STATUS`;
    const catDB = `TARIF_${row.utility}_STATUS`;
    const currentlyDone = notes[statusKey] === 'DONE';
    const nextDone = !currentlyDone;
    const formattedTarget = `${targetMonth}-01`;

    // 1. Immediate visual feedback (slide toggle + gray row)
    setNotes(prev => {
      const next = { ...prev };
      if (nextDone) next[statusKey] = 'DONE';
      else delete next[statusKey];
      return next;
    });

    // 2. Debounce moving DONE rows down so rapid clicks never collide in UI
    if (tarifSortDebounceRef.current) clearTimeout(tarifSortDebounceRef.current);
    tarifSortDebounceRef.current = setTimeout(() => {
      const latest = latestNotesRef.current;
      const doneSet = new Set();
      Object.entries(latest).forEach(([k, v]) => {
        if (v === 'DONE' && k.includes('_TARIF_') && k.endsWith('_STATUS')) {
          const idx = k.indexOf('_TARIF_');
          const out = k.slice(0, idx);
          const util = k.slice(idx + '_TARIF_'.length, -'_STATUS'.length);
          doneSet.add(`${out}_${util}`);
        }
      });
      setSettledTarifDoneKeys(doneSet);
    }, 900);

    // 3. Debounce DB write per row
    if (tarifDbDoneTimersRef.current[row.key]) clearTimeout(tarifDbDoneTimersRef.current[row.key]);
    tarifDbDoneTimersRef.current[row.key] = setTimeout(async () => {
      delete tarifDbDoneTimersRef.current[row.key];
      try {
        if (!nextDone) {
          await supabase
            .from('a_utilities_notes')
            .delete()
            .match({ outlet_code: row.outlet, upload_month: formattedTarget, category: catDB });
        } else {
          await supabase
            .from('a_utilities_notes')
            .upsert(
              { outlet_code: row.outlet, upload_month: formattedTarget, category: catDB, note: 'DONE' },
              { onConflict: 'outlet_code,upload_month,category' }
            );
        }
      } catch (err) {
        console.error('Error saving TARIF Done status:', err);
      }
    }, 400);
  };

  const persistTarifNote = async (outlet, period, utility, text) => {
    const key = `${outlet}_${utility}`;
    const catDB = `TARIF_${utility}`;
    const trimmed = String(text ?? '').trim();
    setTarifNoteStatus(prev => ({ ...prev, [key]: 'saving' }));
    try {
      if (!trimmed) {
        const { error } = await supabase
          .from('a_utilities_notes')
          .delete()
          .match({ outlet_code: outlet, upload_month: period, category: catDB });
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: outlet, upload_month: period, category: catDB, note: text },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
      }
      setTarifNoteStatus(prev => ({ ...prev, [key]: 'saved' }));
    } catch (err) {
      console.error('Error saving TARIF note:', err);
      setTarifNoteStatus(prev => ({ ...prev, [key]: 'error' }));
    }
  };

  const flushTarifPendingNote = (key) => {
    if (tarifNoteTimersRef.current[key]) {
      clearTimeout(tarifNoteTimersRef.current[key]);
      delete tarifNoteTimersRef.current[key];
    }
    const pending = tarifPendingNotesRef.current[key];
    if (pending) {
      delete tarifPendingNotesRef.current[key];
      persistTarifNote(pending.outlet, pending.period, pending.utility, pending.text);
    }
  };

  const handleTarifNoteChange = (row, val) => {
    const period = targetMonth ? `${targetMonth}-01` : '';
    if (!period) return;
    const noteKey = `${row.outlet}_TARIF_${row.utility}`;

    setNotes(prev => {
      const next = { ...prev };
      if (val) next[noteKey] = val;
      else delete next[noteKey];
      return next;
    });

    tarifPendingNotesRef.current[row.key] = { outlet: row.outlet, period, utility: row.utility, text: val };
    setTarifNoteStatus(prev => ({ ...prev, [row.key]: 'saving' }));

    if (tarifNoteTimersRef.current[row.key]) {
      clearTimeout(tarifNoteTimersRef.current[row.key]);
    }
    tarifNoteTimersRef.current[row.key] = setTimeout(() => {
      flushTarifPendingNote(row.key);
    }, 600);
  };

  const exportAnalisa = () => {
    // Buat pemetaan Outlet -> PIC
    const outletPicMap = {};
    pics.forEach(pic => {
      let assignedOutlets = [];
      try { assignedOutlets = typeof pic.accessOutlets === 'string' ? JSON.parse(pic.accessOutlets) : pic.accessOutlets; } catch(e){}
      (assignedOutlets || []).forEach(o => {
        outletPicMap[o.trim().toUpperCase()] = pic.fullname;
      });
    });

    const exportData = groupedAnomalies.map(group => {
      if (group.items.length === 0) return null;
      
      const detailString = group.items.map(item => {
        const dir = item.diff > 0 ? 'NAIK' : 'TURUN';
        return `${item.category} ${dir} ${Math.abs(item.pct).toFixed(0)}% Rp ${Math.abs(item.diff).toLocaleString('id-ID')}`;
      }).join(', ');

      // Kumpulkan semua catatan untuk outlet ini (Summary + per Kategori)
      let combinedNotes = notes[`${group.outlet}_SUMMARY`] || '';
      const catNotes = [];
      categories.forEach(cat => {
        if (notes[`${group.outlet}_${cat}`]) {
          catNotes.push(`${cat}: ${notes[`${group.outlet}_${cat}`]}`);
        }
      });
      if (catNotes.length > 0) {
        combinedNotes += (combinedNotes ? ', ' : '') + catNotes.join(', ');
      }

      const isDone = notes[`${group.outlet}_SUMMARY_STATUS`] === 'DONE' ? 'DONE' : 'OPEN';

      return {
        'PIC': outletPicMap[group.outlet.trim().toUpperCase()] || 'Tidak Ada PIC',
        'Outlet': group.outlet,
        'Keterangan Anomali': detailString,
        'Catatan': combinedNotes,
        'Status': isDone
      };
    }).filter(Boolean);

    // Sort: OPEN dulu, baru DONE. Lalu berdasarkan PIC, lalu Outlet.
    exportData.sort((a, b) => {
      if (a.Status !== b.Status) return a.Status === 'DONE' ? 1 : -1;
      if (a.PIC !== b.PIC) return a.PIC.localeCompare(b.PIC);
      return a.Outlet.localeCompare(b.Outlet);
    });

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Analisis Kenaikan');
    XLSX.writeFile(wb, `Analisis_Anomali_${targetMonth}.xlsx`);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Target Bulan:</label>
            <input type="month" value={targetMonth} onChange={(e) => {
              const val = e.target.value;
              setTargetMonth(val);
              if (val) {
                localStorage.setItem('preferred_target_month', val);
                const [yy, mm] = val.split('-');
                const d = new Date(parseInt(yy), parseInt(mm) - 1, 1);
                d.setMonth(d.getMonth() - 1);
                const cmp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                setCompareMonth(cmp);
                localStorage.setItem('preferred_compare_month', cmp);
              }
            }} className="px-2 py-1 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:border-blue-500 outline-none font-bold text-slate-800" />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Pembanding:</label>
            <input type="month" value={compareMonth} onChange={(e) => {
              setCompareMonth(e.target.value);
              if (e.target.value) localStorage.setItem('preferred_compare_month', e.target.value);
            }} className="px-2 py-1 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:border-blue-500 outline-none font-bold text-slate-800" />
        </div>
      </div>

      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2"><AlertTriangle className="w-5 h-5 text-amber-500"/> Peringatan Kenaikan</h2>
          <p className="text-xs text-slate-500">Menampilkan utilitas yang naik di atas 10% atau 1 Juta Rupiah.</p>
        </div>
        <div className="flex flex-wrap gap-3 mt-4 sm:mt-0">
          <div className="bg-slate-100 p-1 rounded-lg flex flex-wrap text-sm font-medium">
            <button onClick={() => setAnalisaView('list')} className={`px-4 py-1.5 rounded-md transition-colors ${analisaView === 'list' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}>List Baris</button>
            <button onClick={() => setAnalisaView('group')} className={`px-4 py-1.5 rounded-md transition-colors ${analisaView === 'group' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}>Group by Outlet</button>
            <button onClick={() => setAnalisaView('spv')} className={`px-4 py-1.5 rounded-md transition-colors ${analisaView === 'spv' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}>Ringkasan SPV</button>
            <button onClick={() => setAnalisaView('tarif')} className={`px-4 py-1.5 rounded-md transition-colors ${analisaView === 'tarif' ? 'bg-amber-600 shadow-sm text-white font-bold' : 'text-slate-500 hover:text-slate-700'}`}>TARIF</button>
            <button onClick={() => setAnalisaView('copy_wa')} className={`px-4 py-1.5 rounded-md transition-colors ${analisaView === 'copy_wa' ? 'bg-emerald-600 shadow-sm text-white font-bold' : 'text-slate-500 hover:text-slate-700'}`}>Copy WA</button>
          </div>
          {urlOutlet && (
             <button onClick={() => setUrlOutlet(null)} className="px-3 py-1.5 bg-blue-100 text-blue-700 rounded-md text-sm font-medium hover:bg-blue-200 transition-colors flex items-center gap-1">
               <X className="w-3 h-3"/> Filter: {urlOutlet}
             </button>
          )}
          <button onClick={exportAnalisa} className="flex items-center gap-2 px-4 py-2 bg-green-50 text-green-700 hover:bg-green-100 rounded-lg text-sm font-bold transition-colors">
            <Download className="w-4 h-4" /> Export
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20 text-slate-500">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mr-3"></div>
          Memproses Data...
        </div>
      ) : analisaView === 'tarif' ? (
        <div className="space-y-4">
          {/* Controls bar for TARIF */}
          <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={tarifSearch}
                onChange={(e) => setTarifSearch(e.target.value)}
                placeholder="Cari outlet / utilitas (UEL, UWT, UGS)..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 w-64"
              />
              <div className="bg-slate-100 p-1 rounded-lg flex text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setTarifOnlyChanged(true)}
                  className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${tarifOnlyChanged ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}
                >
                  Ada Perubahan (≠ 0)
                </button>
                <button
                  type="button"
                  onClick={() => setTarifOnlyChanged(false)}
                  className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${!tarifOnlyChanged ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}
                >
                  Semua Tarif
                </button>
              </div>
              <span className="text-xs font-bold text-slate-500">
                {sortedTarifRows.length} item
              </span>
            </div>

            <button
              type="button"
              onClick={() => setTarifLoadedFor('')}
              disabled={tarifLoading}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
            >
              Refresh DB2
            </button>
          </div>

          {tarifLoading ? (
            <div className="bg-white rounded-xl border border-slate-200 py-16 flex items-center justify-center text-slate-500 text-sm">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-amber-600 mr-3"></div>
              Mengambil data Tarif dari DB2 ({targetMonth} vs {compareMonth})...
            </div>
          ) : !supabase2 ? (
            <div className="bg-red-50 text-red-700 p-6 rounded-xl border border-red-200 text-sm font-medium">
              Database DB2 tidak terhubung.
            </div>
          ) : sortedTarifRows.length === 0 ? (
            <div className="bg-white text-slate-500 p-10 text-center rounded-xl border border-slate-200 font-medium shadow-sm text-sm">
              Tidak ada data tarif {tarifOnlyChanged ? 'yang berubah ' : ''}untuk periode <b>{targetMonth}</b> vs <b>{compareMonth}</b>.
            </div>
          ) : (
            <div className="space-y-2.5">
              {sortedTarifRows.map((row) => {
                const saveStat = tarifNoteStatus[row.key];
                const isUp = row.diff > 0;
                const isDown = row.diff < 0;
                return (
                  <div
                    key={row.key}
                    className={`rounded-xl border shadow-sm p-3.5 transition-all duration-300 flex flex-col lg:flex-row lg:items-center gap-3 ${
                      row.isDone
                        ? 'bg-slate-100 border-slate-300 grayscale opacity-60'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {/* Outlet + Utility */}
                    <div className="flex items-center gap-2.5 lg:w-44 shrink-0">
                      <span className={`font-black text-sm tracking-wide ${row.isDone ? 'text-slate-500 line-through' : 'text-slate-800'}`}>
                        {row.outlet}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                        {row.utility}
                      </span>
                    </div>

                    {/* Tarif Bulan Lalu vs Bulan Ini vs Selisih (Current - Prev) */}
                    <div className="flex flex-wrap items-center gap-4 text-xs lg:w-[370px] shrink-0">
                      <div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase">Lalu ({compareMonth})</div>
                        <div className="font-bold text-slate-700 tabular-nums">
                          {row.splitPrev ? row.splitPrev : `Rp ${row.tarifPrev.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`}
                        </div>
                      </div>
                      <span className="text-slate-300 font-bold">→</span>
                      <div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase">Current ({targetMonth})</div>
                        <div className="font-bold text-slate-900 tabular-nums">
                          {row.splitCur ? row.splitCur : `Rp ${row.tarifCur.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase">Selisih</div>
                        <div className={`font-black tabular-nums ${
                          isUp ? 'text-red-600' : isDown ? 'text-emerald-600' : 'text-slate-500'
                        }`}>
                          {isUp ? '+' : isDown ? '-' : ''}Rp {Math.abs(row.diff).toLocaleString('id-ID', { maximumFractionDigits: 2 })}
                        </div>
                      </div>
                    </div>

                    {/* Catatan Input */}
                    <div className="flex-1 min-w-0 flex items-center gap-2">
                      <input
                        type="text"
                        value={row.catatan}
                        onChange={(e) => handleTarifNoteChange(row, e.target.value)}
                        onBlur={() => flushTarifPendingNote(row.key)}
                        placeholder={`Catatan tarif ${row.outlet} (${row.utility})...`}
                        className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500"
                      />
                      {saveStat === 'saving' && <span className="text-[10px] text-amber-600 font-semibold shrink-0">Menyimpan...</span>}
                      {saveStat === 'saved' && <span className="text-[10px] text-emerald-600 font-semibold shrink-0">Tersimpan ✓</span>}
                      {saveStat === 'error' && <span className="text-[10px] text-red-600 font-semibold shrink-0">Gagal</span>}
                    </div>

                    {/* Slide Done Toggle */}
                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <label className="relative inline-flex items-center cursor-pointer gap-2 select-none">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={row.isDone}
                          onChange={() => handleToggleTarifDone(row)}
                        />
                        <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-slate-600"></div>
                        <span className={`text-xs font-bold uppercase ${row.isDone ? 'text-slate-600' : 'text-slate-500'}`}>
                          Done
                        </span>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : analisaView === 'copy_wa' ? (
        <div className="space-y-4">
          {copyWaGroups.length === 0 ? (
            <div className="bg-white text-slate-500 p-10 text-center rounded-xl border border-slate-200 font-medium shadow-sm">
              Belum ada komentar utilitas untuk periode <b>{targetMonth}</b>. Tambahkan komentar di pop-up <b>Status &amp; Analisa</b> pada menu <b>Raw Data</b>.
            </div>
          ) : copyWaGroups.map((group) => (
            <div
              key={group.person}
              className={`rounded-xl shadow-sm border overflow-hidden transition-all duration-300 ${
                group.isDone
                  ? 'bg-slate-100 border-slate-300 grayscale opacity-60'
                  : 'bg-white border-slate-200'
              }`}
            >
              <div className={`px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b ${group.isDone ? 'bg-slate-200 border-slate-300' : 'bg-emerald-700 text-white border-emerald-800'}`}>
                <div className="flex items-center gap-2.5">
                  <h3 className={`font-black text-base uppercase tracking-wide ${group.isDone ? 'text-slate-600 line-through' : 'text-white'}`}>
                    {group.person}
                  </h3>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${group.isDone ? 'bg-slate-300 text-slate-600' : 'bg-emerald-600 text-emerald-50 border border-emerald-500'}`}>
                    {group.outlets.length} Outlet
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleCopyWaForPerson(group)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow-sm transition-colors cursor-pointer ${
                      copiedPerson === group.person
                        ? 'bg-blue-600 text-white'
                        : group.isDone
                          ? 'bg-white text-slate-600 border border-slate-300 hover:bg-slate-50'
                          : 'bg-white text-emerald-800 hover:bg-emerald-50'
                    }`}
                    title={`Copy format WA untuk ${group.person}`}
                  >
                    {copiedPerson === group.person ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Tersalin!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy WA
                      </>
                    )}
                  </button>

                  <label className="relative inline-flex items-center cursor-pointer gap-2 select-none">
                    <input
                      type="checkbox"
                      className="sr-only peer"
                      checked={group.isDone}
                      onChange={() => handleToggleCopyWaDone(group.person)}
                    />
                    <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-slate-600"></div>
                    <span className={`text-xs font-bold uppercase ${group.isDone ? 'text-slate-600' : 'text-emerald-50'}`}>
                      Done
                    </span>
                  </label>
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {group.outlets.map((o) => (
                  <div key={o.outlet} className="p-4 flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-sm text-slate-800 tracking-wide">{o.outlet}</span>
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-slate-400 font-semibold">PIC:</span>
                        <select
                          value={o.targetPic}
                          onChange={(e) => handleChangeWaPicInAnalisa(o.outlet, e.target.value, o.defaultSpv)}
                          className="bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                        >
                          {o.defaultSpv && o.defaultSpv !== 'Tanpa PIC' && (
                            <option value={o.defaultSpv}>{o.defaultSpv} (Default SPV)</option>
                          )}
                          {EXTRA_PICS.map(pic => (
                            <option key={pic} value={pic}>{pic}</option>
                          ))}
                          {spvDropdownNames
                            .filter(s => s !== 'Tanpa PIC' && s !== o.defaultSpv && !EXTRA_PICS.includes(s))
                            .map(s => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          <option value="Tanpa PIC">Tanpa PIC</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1.5 pl-1">
                      {o.items.map((it) => (
                        <div key={it.category} className="flex flex-wrap items-start gap-2 text-xs bg-slate-50/80 border border-slate-100 rounded-lg px-3 py-2">
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100 font-bold text-[11px] shrink-0">
                            {it.category}
                          </span>
                          {it.status && it.status !== 'normal' && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                              it.status === 'M+1'
                                ? 'bg-pink-100 text-pink-800 border border-pink-200'
                                : 'bg-[#92D050]/40 text-slate-900 border border-[#92D050]'
                            }`}>
                              {it.status}
                            </span>
                          )}
                          <span className="text-slate-700 whitespace-pre-wrap break-words flex-1 min-w-[180px]">{it.komentar}</span>
                          <select
                            value={it.utilWaPicOverride}
                            onChange={(e) => handleChangeUtilWaPicInAnalisa(o.outlet, it.category, e.target.value)}
                            className="bg-white border border-slate-200 rounded px-2 py-0.5 text-[11px] font-bold text-slate-600 focus:outline-none focus:border-blue-500 cursor-pointer shrink-0"
                            title={`Ubah PIC khusus ${it.category}`}
                          >
                            <option value="">Ikut Outlet ({o.targetPic})</option>
                            {EXTRA_PICS.map(pic => (
                              <option key={pic} value={pic}>{pic}</option>
                            ))}
                            {spvDropdownNames
                              .filter(s => s !== 'Tanpa PIC' && !EXTRA_PICS.includes(s))
                              .map(s => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            <option value="Tanpa PIC">Tanpa PIC</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : anomalies.length === 0 ? (
        <div className="bg-emerald-50 text-emerald-700 p-10 text-center rounded-xl border border-emerald-200 font-bold shadow-sm">
          Bagus! Tidak ada kenaikan mencurigakan bulan ini.
        </div>
      ) : analisaView === 'list' ? (
        <div className="grid grid-cols-1 gap-3">
          {groupedAnomalies.map((group, i) => (
            <div key={i} className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-col md:flex-row justify-between gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-2">
                  <span className="font-black text-slate-800 uppercase tracking-wider">{group.outlet}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {group.items.map(item => (
                    <div 
                      key={item.category} 
                      className="bg-slate-50 p-2 rounded-lg border border-slate-100 flex items-center justify-between cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleAnomalyClick(item.outlet, item.category)}
                      title="Klik untuk melihat detail per transaksi"
                    >
                      <span className="px-2 py-0.5 bg-blue-50 text-blue-700 text-[10px] font-bold rounded mr-2">{item.category}</span>
                      <span className="text-sm text-slate-600 flex-1">
                        {item.diff > 0 ? 'Naik' : 'Turun'} <span className={`font-bold ${item.diff > 0 ? 'text-red-600' : 'text-emerald-600'}`}>Rp {Math.abs(item.diff).toLocaleString('id-ID')} ({Math.abs(item.pct).toFixed(1)}%)</span> dari Rp {item.prev.toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="w-full md:w-1/3 group">
                <label className="text-[10px] font-bold text-slate-400 uppercase mb-1 block">Catatan Analisis</label>
                {editingNote?.outlet === group.outlet && editingNote?.category === 'SUMMARY' ? (
                  <div className="flex gap-2 h-24">
                    <textarea autoFocus value={editingNote.text} onChange={e => setEditingNote({...editingNote, text: e.target.value})} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveNote(); } }} placeholder="Ketik alasan anomali outlet ini..." className="flex-1 px-3 py-2 text-sm border border-blue-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-100 resize-none"></textarea>
                    <div className="flex flex-col gap-1">
                      <button onClick={saveNote} disabled={savingNote} className="px-3 py-2 bg-blue-600 text-white rounded font-medium text-sm hover:bg-blue-700 h-10"><Check className="w-4 h-4"/></button>
                      <button onClick={() => setEditingNote(null)} className="px-3 py-2 bg-slate-100 text-slate-600 rounded font-medium text-sm hover:bg-slate-200 h-10"><X className="w-4 h-4"/></button>
                    </div>
                  </div>
                ) : notes[`${group.outlet}_SUMMARY`] ? (
                  <div onClick={() => setEditingNote({outlet: group.outlet, category: 'SUMMARY', text: notes[`${group.outlet}_SUMMARY`]})} className="p-3 bg-yellow-50 text-yellow-800 text-sm rounded-lg border border-yellow-200 cursor-pointer hover:bg-yellow-100 whitespace-pre-wrap h-full min-h-[6rem]">
                    {notes[`${group.outlet}_SUMMARY`]}
                  </div>
                ) : (
                  <div onClick={() => setEditingNote({outlet: group.outlet, category: 'SUMMARY', text: ''})} className="p-3 border border-dashed border-slate-300 text-slate-400 text-sm rounded-lg cursor-pointer hover:bg-slate-50 hover:text-blue-500 opacity-50 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 h-full min-h-[6rem]">
                    <MessageSquare className="w-4 h-4"/> Tambah Catatan
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : analisaView === 'group' ? (
        <div className="space-y-6">
          {Object.entries(
            anomalies.reduce((acc, curr) => {
              if (!acc[curr.outlet]) acc[curr.outlet] = [];
              acc[curr.outlet].push(curr);
              return acc;
            }, {})
          ).map(([outletName, items]) => (
            <div key={outletName} className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="bg-slate-50 px-4 py-3 border-b border-slate-200">
                <h3 className="font-black text-slate-800 text-lg uppercase tracking-wide">{outletName}</h3>
              </div>
              <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
                {items.map((item, i) => (
                  <div key={i} className={`flex flex-col gap-2 p-4 rounded-lg border relative ${item.diff > 0 ? 'bg-red-50/30 border-red-100' : 'bg-emerald-50/30 border-emerald-100'}`}>
                    <div className={`flex justify-between items-start cursor-pointer p-1 -m-1 rounded transition-colors ${item.diff > 0 ? 'hover:bg-red-50/50' : 'hover:bg-emerald-50/50'}`} onClick={() => handleAnomalyClick(item.outlet, item.category)}>
                      <div>
                        <span className="px-2 py-0.5 bg-blue-100 text-blue-800 text-xs font-bold rounded uppercase tracking-wider">{item.category}</span>
                        <div className="mt-2 text-sm text-slate-600">Bulan Ini: <span className="font-bold text-slate-800">Rp {item.current.toLocaleString('id-ID')}</span></div>
                        <div className="text-xs text-slate-500">Bulan Lalu: Rp {item.prev.toLocaleString('id-ID')}</div>
                      </div>
                      <div className="text-right">
                        <div className={`font-black ${item.diff > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                          {item.diff > 0 ? '▲' : '▼'} Rp {Math.abs(item.diff).toLocaleString('id-ID')}
                        </div>
                        <div className={`text-xs font-bold px-1.5 py-0.5 rounded inline-block mt-1 ${item.diff > 0 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {item.diff > 0 ? '+' : '-'}{Math.abs(item.pct).toFixed(1)}%
                        </div>
                      </div>
                    </div>
                    
                    <div className={`mt-2 pt-2 border-t group ${item.diff > 0 ? 'border-red-100/50' : 'border-emerald-100/50'}`}>
                       {editingNote?.outlet === item.outlet && editingNote?.category === item.category ? (
                        <div className="flex gap-2">
                          <input type="text" autoFocus value={editingNote.text} onChange={e => setEditingNote({...editingNote, text: e.target.value})} onKeyDown={e => { if(e.key === 'Enter') saveNote() }} disabled={generatingNote} placeholder="Catatan..." className="flex-1 px-2 py-1 text-xs border border-blue-300 rounded focus:outline-none" />
                            <button onClick={() => handleGenerateAutoNote(item.outlet, item.category)} disabled={generatingNote} title="Auto-generate dari DB2" className="px-2 bg-purple-100 text-purple-700 hover:bg-purple-200 rounded transition-colors"><Wand2 className="w-3 h-3"/></button>
                          <button onClick={saveNote} disabled={savingNote} className="px-2 bg-blue-600 text-white rounded"><Check className="w-3 h-3"/></button>
                          <button onClick={() => setEditingNote(null)} className="px-2 bg-slate-200 text-slate-600 rounded"><X className="w-3 h-3"/></button>
                        </div>
                      ) : notes[`${item.outlet}_${item.category}`] ? (
                        <div onClick={() => setEditingNote({outlet: item.outlet, category: item.category, text: notes[`${item.outlet}_${item.category}`]})} className="p-2 bg-yellow-50 text-yellow-800 text-xs rounded border border-yellow-200 cursor-pointer hover:bg-yellow-100">
                          <span className="font-bold">Catatan:</span> {notes[`${item.outlet}_${item.category}`]}
                        </div>
                      ) : (
                        <div className="flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity">
                          <div onClick={() => setEditingNote({outlet: item.outlet, category: item.category, text: ''})} className="text-xs text-slate-400 cursor-pointer hover:text-blue-500 flex items-center gap-1">
                            <MessageSquare className="w-3 h-3"/> Tambah Catatan Analisis
                          </div>
                          <button onClick={(e) => { e.stopPropagation(); handleGenerateAutoNote(item.outlet, item.category); }} disabled={generatingNote} className="px-2 py-0.5 bg-blue-600 text-white text-[10px] font-bold rounded shadow flex items-center gap-1 hover:bg-blue-700 transition-colors disabled:opacity-50"><Wand2 className="w-3 h-3"/> Auto DB2</button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : analisaView === 'pic' ? (
        <div className="space-y-8">
          {groupedByPic.map((group, i) => (
            <div key={i} className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
               <div className="bg-blue-50 px-4 py-3 border-b border-slate-200">
                 <h3 className="font-black text-blue-800 text-lg uppercase tracking-wide">{group.picName}</h3>
               </div>
               <div className="p-4 grid grid-cols-1 gap-4">
                 {group.items.map(item => {
                   const isMasterDone = notes[`${item.outlet}_SUMMARY_STATUS`] === 'DONE';
                   return (
                     <div key={item.outlet} className={`p-2 rounded border flex flex-col md:flex-row items-center gap-3 transition-all ${isMasterDone ? 'bg-slate-50 border-slate-200 grayscale opacity-70' : 'bg-white border-slate-200 hover:bg-slate-50'}`}>
                       <div className="font-black text-slate-800 uppercase text-xs w-20 shrink-0 text-center md:text-left">{item.outlet}</div>
                       
                       <div className="flex-1 min-w-0 flex flex-col gap-1 w-full">
                         {item.anomalies.map((ano, idx) => {
                             const isUtilDone = notes[`${item.outlet}_${ano.category}_STATUS`] === 'DONE';
                             const noteText = notes[`${item.outlet}_${ano.category}`];
                             return (
                               <div key={ano.category} className="flex items-center gap-2 text-[10px]">
                                 <span className={`px-1.5 py-0.5 rounded shrink-0 ${isUtilDone || isMasterDone ? 'bg-slate-100 text-slate-400 line-through' : 'bg-red-50 text-red-700 font-medium'}`}>
                                   {ano.category} {ano.diff > 0 ? 'NAIK' : 'TURUN'} {Math.abs(ano.pct).toFixed(0)}%
                                 </span>
                                 <span className="text-slate-600 truncate flex-1">{noteText ? `- ${noteText}` : ''}</span>
                               </div>
                             );
                         })}
                       </div>
                       
                       <div className="flex items-center gap-2 shrink-0">
                         <span className="text-[10px] font-bold text-slate-500 uppercase">Done</span>
                         <label className="relative inline-flex items-center cursor-pointer">
                           <input type="checkbox" className="sr-only peer" checked={isMasterDone} onChange={() => toggleStatus(item.outlet, 'SUMMARY')} />
                           <div className="w-7 h-3.5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-2.5 after:w-2.5 after:transition-all peer-checked:bg-blue-600"></div>
                         </label>
                       </div>
                     </div>
                   );
                 })}
               </div>
            </div>
          ))}
        </div>
      ) : analisaView === 'spv' ? (
        <div className="space-y-6">
          {groupedBySpv.length === 0 ? (
            <div className="bg-blue-50 text-blue-700 p-8 text-center rounded-xl border border-blue-200 font-bold">
              Tidak ada data anomali atau kosong. Pastikan PIC sudah terdaftar di database.
            </div>
          ) : groupedBySpv.map((spvGroup, gi) => (
            <div key={gi} className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="bg-indigo-600 px-5 py-3 flex items-center justify-between">
                <h3 className="font-black text-white text-base uppercase tracking-wide">{spvGroup.picName}</h3>
                <div className="flex items-center gap-2">
                  {spvGroup.anomalyItems.length > 0 && <span className="text-[10px] font-bold bg-red-500/80 text-white px-2 py-0.5 rounded-full">{spvGroup.anomalyItems.length} Anomali</span>}
                  {spvGroup.blankItems.length > 0 && <span className="text-[10px] font-bold bg-yellow-300/80 text-indigo-900 px-2 py-0.5 rounded-full">{spvGroup.blankItems.length} Kosong</span>}
                </div>
              </div>

              {spvGroup.anomalyItems.length > 0 && (
                <div>
                  <div className="bg-red-50 px-5 py-2 border-b border-red-100">
                    <span className="text-xs font-black text-red-700 uppercase tracking-wider">⚡ Deteksi Lonjakan / Anomali Tagihan</span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {spvGroup.anomalyItems.map(item => {
                      const collapseKey = `${spvGroup.picName}_${item.outlet}`;
                      const isCollapsed = collapsedOutlets.has(collapseKey);
                      const isMasterDone = notes[`${item.outlet}_SUMMARY_STATUS`] === 'DONE';
                      const hasRedAlert = item.anomalies.some(a => Math.abs(a.diff) > 1000000 || Math.abs(a.pct) > 30);
                      return (
                        <div key={item.outlet} className={`transition-all ${isMasterDone ? 'opacity-50 grayscale' : ''}`}>
                          <div
                            className={`flex items-center gap-3 px-4 py-2 cursor-pointer hover:bg-slate-50 ${hasRedAlert && !isMasterDone ? 'border-l-4 border-red-500' : 'border-l-4 border-amber-400'}`}
                            onClick={() => toggleCollapse(collapseKey)}
                          >
                            <span className="font-black text-xs text-slate-700 w-16 shrink-0">{item.outlet}</span>
                            <div className="flex-1 flex flex-wrap gap-1.5 min-w-0">
                              {item.anomalies.map(a => {
                                const isRed = Math.abs(a.diff) > 1000000 || Math.abs(a.pct) > 30;
                                return (
                                  <span key={a.category} className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${isRed ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                                    {a.category} {a.diff > 0 ? '\u25b2' : '\u25bc'}{Math.abs(a.pct).toFixed(0)}%
                                  </span>
                                );
                              })}
                              {notes[`${item.outlet}_SUMMARY`] && (
                                <span className="text-[10px] text-slate-500 italic truncate">&mdash; {notes[`${item.outlet}_SUMMARY`]}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {isMasterDone && <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">✓ Done</span>}
                              <span className="text-[10px] text-slate-400">{isCollapsed ? '\u25bc' : '\u25b2'}</span>
                            </div>
                          </div>
                          {!isCollapsed && (
                            <div className="bg-slate-50 px-4 pb-3 pt-1 border-t border-slate-100">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
                                {item.anomalies.map(a => {
                                  const isRed = Math.abs(a.diff) > 1000000 || Math.abs(a.pct) > 30;
                                  const noteText = notes[`${item.outlet}_${a.category}`];
                                  const isUtilDone = notes[`${item.outlet}_${a.category}_STATUS`] === 'DONE';
                                  return (
                                    <div key={a.category} className={`rounded-lg p-2.5 border ${isRed ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'} ${isUtilDone ? 'opacity-50' : ''}`}>
                                      <div className="flex items-center justify-between mb-1 cursor-pointer hover:opacity-80" onClick={() => handleAnomalyClick(item.outlet, a.category, spvGroup.picName)} title="Lihat Raw Data">
                                        <span className={`text-[11px] font-black ${isRed ? 'text-red-700' : 'text-amber-700'} underline decoration-dotted underline-offset-2`}>{a.category}</span>
                                        <span className={`text-[11px] font-bold ${a.diff > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                                          {a.diff > 0 ? '\u25b2' : '\u25bc'} {Math.abs(a.pct).toFixed(1)}% &middot; Rp {Math.abs(a.diff).toLocaleString('id-ID')}
                                        </span>
                                      </div>
                                      {editingNote?.outlet === item.outlet && editingNote?.category === a.category ? (
                                        <div className="flex gap-1.5">
                                          <input type="text" autoFocus value={editingNote.text} onChange={e => setEditingNote({...editingNote, text: e.target.value})} onKeyDown={e => { if(e.key === 'Enter') saveNote() }} disabled={generatingNote} placeholder="Catatan..." className="flex-1 px-2 py-1 text-xs border border-blue-300 rounded focus:outline-none" />
                                          <button onClick={() => handleGenerateAutoNote(item.outlet, a.category)} disabled={generatingNote} title="Auto-generate dari DB2" className="px-1.5 bg-purple-100 text-purple-700 hover:bg-purple-200 rounded transition-colors"><Wand2 className="w-3 h-3"/></button>
                                          <button onClick={saveNote} disabled={savingNote} className="px-1.5 bg-blue-600 text-white rounded"><Check className="w-3 h-3"/></button>
                                          <button onClick={() => setEditingNote(null)} className="px-1.5 bg-slate-200 text-slate-600 rounded"><X className="w-3 h-3"/></button>
                                        </div>
                                      ) : noteText ? (
                                        <div className="flex items-start gap-1 mt-2">
                                          <div onClick={() => setEditingNote({outlet: item.outlet, category: a.category, text: noteText})} className="flex-1 text-[10px] text-yellow-800 bg-yellow-50 border border-yellow-200 rounded px-1.5 py-1 cursor-pointer hover:bg-yellow-100">{noteText}</div>
                                          <button onClick={(e) => { e.stopPropagation(); handleGenerateAutoNote(item.outlet, a.category); }} disabled={generatingNote} className="px-1.5 py-1 bg-blue-600 text-white text-[9px] font-bold rounded shadow flex items-center justify-center hover:bg-blue-700 transition-colors disabled:opacity-50" title="Regenerate Auto Note DB2"><Wand2 className="w-3 h-3"/></button>
                                        </div>
                                      ) : (
                                        <div className="flex items-center justify-between mt-2">
                                          <div onClick={() => setEditingNote({outlet: item.outlet, category: a.category, text: ''})} className="text-[10px] text-slate-400 cursor-pointer hover:text-blue-500 flex items-center gap-1"><MessageSquare className="w-2.5 h-2.5"/> Tambah Catatan Analisis</div>
                                          <button onClick={(e) => { e.stopPropagation(); handleGenerateAutoNote(item.outlet, a.category); }} disabled={generatingNote} className="px-1.5 py-0.5 bg-blue-600 text-white text-[9px] font-bold rounded shadow flex items-center gap-1 hover:bg-blue-700 transition-colors disabled:opacity-50"><Wand2 className="w-2.5 h-2.5"/> Auto DB2</button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="flex items-center justify-between pt-1 border-t border-slate-200">
                                {editingNote?.outlet === item.outlet && editingNote?.category === 'SUMMARY' ? (
                                  <div className="flex gap-2 flex-1">
                                    <input type="text" autoFocus value={editingNote.text} onChange={e => setEditingNote({...editingNote, text: e.target.value})} onKeyDown={e => { if(e.key === 'Enter') saveNote() }} placeholder="Catatan ringkasan outlet..." className="flex-1 px-2 py-1 text-xs border border-blue-300 rounded focus:outline-none" />
                                    <button onClick={saveNote} disabled={savingNote} className="px-2 bg-blue-600 text-white rounded text-xs"><Check className="w-3 h-3"/></button>
                                    <button onClick={() => setEditingNote(null)} className="px-2 bg-slate-200 text-slate-600 rounded text-xs"><X className="w-3 h-3"/></button>
                                  </div>
                                ) : (
                                  <div onClick={() => setEditingNote({outlet: item.outlet, category: 'SUMMARY', text: notes[`${item.outlet}_SUMMARY`] || ''})} className="text-[10px] text-slate-500 cursor-pointer hover:text-blue-500 flex-1 truncate">
                                    {notes[`${item.outlet}_SUMMARY`] ? <span className="text-yellow-800">📝 {notes[`${item.outlet}_SUMMARY`]}</span> : '+ Catatan ringkasan outlet'}
                                  </div>
                                )}
                                <label className="relative inline-flex items-center cursor-pointer gap-1.5 ml-3 shrink-0">
                                  <input type="checkbox" className="sr-only peer" checked={isMasterDone} onChange={() => toggleStatus(item.outlet, 'SUMMARY')} />
                                  <div className="w-7 h-3.5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-2.5 after:w-2.5 after:transition-all peer-checked:bg-emerald-500"></div>
                                  <span className="text-[10px] font-bold text-slate-500">Done</span>
                                </label>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {spvGroup.blankItems.length > 0 && (
                <div>
                  <div className="bg-yellow-50 px-5 py-2 border-t border-b border-yellow-100">
                    <span className="text-xs font-black text-yellow-700 uppercase tracking-wider">⏳ Menunggu Inputan / Data Kosong</span>
                  </div>
                  <div className="flex flex-wrap gap-2 px-5 py-3">
                    {spvGroup.blankItems.map(item => {
                      const collapseKey = `blank_${spvGroup.picName}_${item.outlet}`;
                      const isCollapsed = collapsedOutlets.has(collapseKey);
                      return (
                        <div key={item.outlet} className="border border-yellow-200 rounded-lg overflow-hidden">
                          <div className="flex items-center gap-2 px-3 py-1.5 bg-yellow-50 cursor-pointer hover:bg-yellow-100" onClick={() => toggleCollapse(collapseKey)}>
                            <span className="text-xs font-black text-yellow-800">{item.outlet}</span>
                            <span className="text-[10px] text-yellow-600">{isCollapsed ? '\u25bc' : '\u25b2'}</span>
                          </div>
                          {!isCollapsed && (
                            <div className="px-3 pb-2 pt-1 bg-white min-w-[140px]">
                              {editingNote?.outlet === item.outlet && editingNote?.category === 'SUMMARY' ? (
                                <div className="flex gap-1.5">
                                  <input type="text" autoFocus value={editingNote.text} onChange={e => setEditingNote({...editingNote, text: e.target.value})} onKeyDown={e => { if(e.key === 'Enter') saveNote() }} placeholder="Catatan..." className="flex-1 px-2 py-1 text-xs border border-blue-300 rounded focus:outline-none" />
                                  <button onClick={saveNote} disabled={savingNote} className="px-1.5 bg-blue-600 text-white rounded"><Check className="w-3 h-3"/></button>
                                  <button onClick={() => setEditingNote(null)} className="px-1.5 bg-slate-200 text-slate-600 rounded"><X className="w-3 h-3"/></button>
                                </div>
                              ) : (
                                <div onClick={() => setEditingNote({outlet: item.outlet, category: 'SUMMARY', text: notes[`${item.outlet}_SUMMARY`] || ''})} className="text-[10px] cursor-pointer text-slate-500 hover:text-blue-500">
                                  {notes[`${item.outlet}_SUMMARY`] ? <span className="text-yellow-800">📝 {notes[`${item.outlet}_SUMMARY`]}</span> : '+ Tambah catatan'}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : null}

      {/* Drilldown Modal */}
      {showDrilldown && (() => {
        const activeOutlet = drilldownTarget.outlet;
        const defaultSpv = activeOutlet ? (outletDefaultSpvMap[String(activeOutlet).trim().toUpperCase()] || 'Tanpa PIC') : 'Tanpa PIC';
        const currentWaPic = activeOutlet ? (notes[`${activeOutlet}_WA_PIC`] || defaultSpv) : 'Tanpa PIC';

        return (
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
              {/* Modal Header */}
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap justify-between items-center gap-3 bg-slate-50">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <MessageSquare className="w-5 h-5 text-blue-600 shrink-0" />
                    <h3 className="font-black text-slate-800 text-base">
                      Raw Data Drilldown - Outlet: <span className="text-blue-600">{drilldownOutlet}</span>
                    </h3>
                    {activeOutlet && (
                      <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
                        SPV: {defaultSpv}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">Periode Analisa: {targetMonth} &amp; {compareMonth}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Prev / Index / Next */}
                  {drilldownNavList.length > 0 && (
                    <div className="flex items-center bg-white border border-slate-300 rounded-lg shadow-sm overflow-hidden">
                      <button
                        type="button"
                        onClick={handleDrillPrev}
                        disabled={currentDrillIndex <= 0}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed border-r border-slate-200 transition-colors cursor-pointer"
                        title="Baris Sebelumnya"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        Prev
                      </button>
                      <span className="px-2.5 py-1 text-xs font-bold text-slate-700 bg-slate-50 tabular-nums">
                        {currentDrillIndex >= 0 ? `${currentDrillIndex + 1}/${drilldownNavList.length}` : `-/${drilldownNavList.length}`}
                      </span>
                      <button
                        type="button"
                        onClick={handleDrillNext}
                        disabled={currentDrillIndex < 0 || currentDrillIndex >= drilldownNavList.length - 1}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed border-l border-slate-200 transition-colors cursor-pointer"
                        title="Baris Berikutnya"
                      >
                        Next
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Toggle Status & Analisa */}
                  <button
                    type="button"
                    onClick={() => setShowDrilldownAnalisa(prev => !prev)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border shadow-sm transition-colors cursor-pointer ${
                      showDrilldownAnalisa
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Status &amp; Analisa
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      flushModalPendingKomentar();
                      setShowDrilldown(false);
                    }}
                    className="p-1.5 bg-slate-200 rounded-full text-slate-500 hover:text-slate-800 hover:bg-slate-300 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4"/>
                  </button>
                </div>
              </div>

              {/* Modal Body: Raw Data di atas, Status & Analisa di bawah */}
              <div className="overflow-y-auto bg-slate-50/50 flex-1">
                {/* Raw Data Section (di atas) */}
                <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-black text-slate-600 uppercase tracking-wider">
                      Raw Data ({drilldownTarget.category})
                    </span>
                    <select
                      value={rawCustomMonth}
                      onChange={(e) => handleRawCustomMonthChange(e.target.value)}
                      className="text-xs font-bold bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer shadow-xs"
                      title="Tambah / Pilih Bulan Custom ke Raw Data"
                    >
                      <option value="">Bulan Raw: Default ({compareMonth} &amp; {targetMonth})</option>
                      {availableRawMonths.map(m => (
                        <option key={m} value={m}>
                          + {formatUIDate(`${m}-01`)} ({m})
                        </option>
                      ))}
                    </select>
                    {nextTargetMonth && (
                      <button
                        type="button"
                        onClick={handleToggleRawNextMonth}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer shadow-xs ${
                          rawIncludeNextMonth
                            ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300'
                        }`}
                        title={`Otomatis tambah bulan depan (${nextTargetMonth}) ke Raw Data`}
                      >
                        {rawIncludeNextMonth ? `✓ Bulan+1 (${formatUIDate(`${nextTargetMonth}-01`)})` : '+ Bulan+1'}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                    <span>Bulan aktif:</span>
                    {activeRawMonths.map(m => (
                      <span
                        key={m}
                        className={`px-2 py-0.5 rounded font-bold border ${
                          m === nextTargetMonth
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : m === rawCustomMonth
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-blue-50 text-blue-700 border-blue-200'
                        }`}
                      >
                        {formatUIDate(`${m}-01`)}
                      </span>
                    ))}
                  </div>
                </div>
                {drillLoading ? (
                  <div className="flex justify-center py-16 text-slate-500">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mr-3"></div>
                    Memuat Data...
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm whitespace-nowrap">
                      <thead className="bg-white sticky top-0 shadow-sm z-10">
                        <tr>
                          <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase tracking-wider">Trx Date</th>
                          <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase tracking-wider">Bulan Data</th>
                          <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase tracking-wider">Account Number</th>
                          <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase tracking-wider">Account Description</th>
                          <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase tracking-wider text-right">Debit</th>
                          <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase tracking-wider text-right">Kredit</th>
                          <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase tracking-wider">Referensi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {drilldownData.length > 0 ? drilldownData.map((d, i) => (
                          <tr key={i} className="hover:bg-slate-50">
                            <td className="px-4 py-2 font-medium text-slate-700">{formatUIDate(d.trx_date)}</td>
                            <td className="px-4 py-2 text-xs font-bold text-blue-700 bg-blue-50/50">{formatUIDate(d.upload_month)}</td>
                            <td className="px-4 py-2 text-slate-500 font-mono text-xs">{d.account_number}</td>
                            <td className="px-4 py-2 text-slate-600 max-w-[200px] truncate" title={d.account_description}>{d.account_description}</td>
                            <td className="px-4 py-2 text-right font-medium text-slate-700">{d.debit_amount.toLocaleString('id-ID')}</td>
                            <td className="px-4 py-2 text-right font-medium text-slate-700">{d.credit_amount.toLocaleString('id-ID')}</td>
                            <td className="px-4 py-2 text-slate-500 text-xs min-w-[200px] whitespace-normal break-words">{d.reference}</td>
                          </tr>
                        )) : (
                          <tr>
                            <td colSpan="7" className="text-center py-10 text-slate-500 text-sm">Tidak ada data mentah yang ditemukan.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Status & Analisa Section (di bawah Raw Data) */}
                {showDrilldownAnalisa && activeOutlet && (
                  <div className="p-4 bg-slate-100/80 border-t border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-blue-600" />
                        Status &amp; Analisa — {activeOutlet} ({targetMonth})
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-slate-600">Kirim WA ke:</span>
                        <select
                          value={currentWaPic}
                          onChange={(e) => handleChangeWaPicInAnalisa(activeOutlet, e.target.value, defaultSpv)}
                          className="bg-white border border-slate-300 rounded-md px-2.5 py-1 text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                        >
                          {defaultSpv && defaultSpv !== 'Tanpa PIC' && (
                            <option value={defaultSpv}>{defaultSpv} (Default SPV)</option>
                          )}
                          {EXTRA_PICS.map(pic => (
                            <option key={pic} value={pic}>{pic}</option>
                          ))}
                          {spvDropdownNames
                            .filter(s => s !== 'Tanpa PIC' && s !== defaultSpv && !EXTRA_PICS.includes(s))
                            .map(s => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          <option value="Tanpa PIC">Tanpa PIC</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {drilldownAnalisaItems.map((item) => {
                        const saveStat = modalKomentarStatus[item.category];
                        const isActiveCat = item.category === drilldownTarget.category;
                        const utilWaPic = notes[`${activeOutlet}_${item.category}_WA_PIC`] || '';
                        return (
                          <div
                            key={item.category}
                            className={`bg-white rounded-xl border p-3 shadow-sm ${
                              isActiveCat ? 'border-blue-400 ring-1 ring-blue-200' : 'border-slate-200'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 pb-1.5 border-b border-slate-100">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleAnomalyClick(activeOutlet, item.category, drilldownTarget.spvName)}
                                  className="flex items-center gap-1.5 font-black text-xs text-slate-800 hover:text-blue-600 transition-colors cursor-pointer"
                                  title={`Tampilkan Raw Data ${item.category} (bulan current & lalu)`}
                                >
                                  <span className="underline decoration-dotted underline-offset-2">{item.category}</span>
                                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${isActiveCat ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                                    {isActiveCat ? 'Raw Aktif' : 'Lihat Raw'}
                                  </span>
                                </button>
                                {item.doneStatus && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                    DONE
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {saveStat === 'saving' && <span className="text-[10px] text-amber-600 font-semibold">Menyimpan...</span>}
                                {saveStat === 'saved' && <span className="text-[10px] text-emerald-600 font-semibold">Tersimpan ✓</span>}
                                {saveStat === 'error' && <span className="text-[10px] text-red-600 font-semibold">Gagal</span>}
                                {(item.current > 0 || item.prev > 0) && (
                                  <span
                                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded tabular-nums ${
                                      item.diff > 0
                                        ? 'bg-red-50 text-red-600 border border-red-200'
                                        : item.diff < 0
                                          ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                                          : 'bg-slate-50 text-slate-500 border border-slate-200'
                                    }`}
                                    title={`Bulan Ini: Rp ${item.current.toLocaleString('id-ID')} | Bulan Lalu: Rp ${item.prev.toLocaleString('id-ID')}`}
                                  >
                                    {item.diff > 0 ? '▲' : item.diff < 0 ? '▼' : ''} {Math.abs(item.pct).toFixed(1)}% · Rp {Math.abs(item.diff).toLocaleString('id-ID')}
                                  </span>
                                )}
                                {['Listrik', 'PAM', 'Gas'].includes(item.category) && (
                                  <button
                                    type="button"
                                    onClick={() => handleModalAutoDb2(activeOutlet, item.category)}
                                    disabled={Boolean(modalAutoDb2Loading[item.category])}
                                    className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold rounded shadow-sm flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer"
                                    title={`Auto-generate analisis ${item.category} dari DB2`}
                                  >
                                    <Wand2 className={`w-3 h-3 ${modalAutoDb2Loading[item.category] ? 'animate-spin' : ''}`} />
                                    {modalAutoDb2Loading[item.category] ? '...' : 'Auto DB2'}
                                  </button>
                                )}
                                <select
                                  value={utilWaPic}
                                  onChange={(e) => handleChangeUtilWaPicInAnalisa(activeOutlet, item.category, e.target.value)}
                                  className="bg-slate-50 border border-slate-200 rounded-md px-2 py-0.5 text-[11px] font-bold text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                                  title={`Pilih PIC khusus ${item.category}`}
                                >
                                  <option value="">Ikut Outlet ({currentWaPic})</option>
                                  {EXTRA_PICS.map(pic => (
                                    <option key={pic} value={pic}>{pic}</option>
                                  ))}
                                  {spvDropdownNames
                                    .filter(s => s !== 'Tanpa PIC' && !EXTRA_PICS.includes(s))
                                    .map(s => (
                                      <option key={s} value={s}>{s}</option>
                                    ))}
                                  <option value="Tanpa PIC">Tanpa PIC</option>
                                </select>
                              </div>
                            </div>

                            <div className="space-y-1.5 text-xs">
                              <div className="flex items-center gap-1.5">
                                <span className="text-slate-500 font-semibold min-w-[64px]">status :</span>
                                {item.status === 'M+1' ? (
                                  <span className="px-2 py-0.5 rounded bg-pink-100 text-pink-800 border border-pink-200 font-bold text-[11px]">
                                    M+1
                                  </span>
                                ) : item.status === 'Blank' ? (
                                  <span className="px-2 py-0.5 rounded bg-[#92D050]/40 text-slate-900 border border-[#92D050] font-bold text-[11px]">
                                    Blank
                                  </span>
                                ) : item.status === 'normal' ? (
                                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-bold text-[11px]">
                                    normal
                                  </span>
                                ) : (
                                  <span className="text-slate-400"></span>
                                )}
                              </div>

                              <div className="flex items-start gap-1.5">
                                <span className="text-slate-500 font-semibold min-w-[64px] shrink-0 pt-0.5">analisis :</span>
                                <div className="flex-1 min-w-0">
                                  {editingModalAnalisis?.category === item.category ? (
                                    <div className="space-y-1.5">
                                      <textarea
                                        rows={2}
                                        autoFocus
                                        value={editingModalAnalisis.text}
                                        onChange={(e) => setEditingModalAnalisis(prev => ({ ...prev, text: e.target.value }))}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Escape') {
                                            setEditingModalAnalisis(null);
                                          } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                            e.preventDefault();
                                            handleSaveModalAnalisis(activeOutlet, item.category, editingModalAnalisis.text);
                                          }
                                        }}
                                        placeholder={`Ketik analisis ${item.category}...`}
                                        className="w-full px-2 py-1 text-xs bg-white border border-blue-400 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 resize-y"
                                      />
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleSaveModalAnalisis(activeOutlet, item.category, editingModalAnalisis.text)}
                                          disabled={Boolean(modalAnalisisSaving[item.category])}
                                          className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold rounded flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer"
                                        >
                                          <Check className="w-2.5 h-2.5" />
                                          {modalAnalisisSaving[item.category] ? 'Menyimpan...' : 'Simpan'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingModalAnalisis(null)}
                                          disabled={Boolean(modalAnalisisSaving[item.category])}
                                          className="px-2 py-0.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold rounded transition-colors cursor-pointer"
                                        >
                                          Batal
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex items-start justify-between gap-2">
                                      <span
                                        onClick={() => setEditingModalAnalisis({ category: item.category, text: item.analisis || '' })}
                                        className={`whitespace-pre-wrap break-words flex-1 min-w-0 rounded px-1 -mx-1 transition-colors cursor-pointer hover:bg-slate-100 ${
                                          item.analisis ? 'text-slate-700' : 'text-slate-400 italic'
                                        }`}
                                        title="Klik untuk edit analisis"
                                      >
                                        {item.analisis || '(Kosong)'}
                                      </span>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => setEditingModalAnalisis({ category: item.category, text: item.analisis || '' })}
                                          className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                                          title="Edit analisis"
                                        >
                                          <Pencil className="w-3 h-3" />
                                        </button>
                                        {item.analisis && (
                                          <button
                                            type="button"
                                            onClick={() => handleSaveModalAnalisis(activeOutlet, item.category, '')}
                                            disabled={Boolean(modalAnalisisSaving[item.category])}
                                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors disabled:opacity-50 cursor-pointer"
                                            title="Hapus analisis"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                  {modalAutoDb2Msg[item.category] && modalAutoDb2Msg[item.category] !== 'ok' && (
                                    <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                                      {modalAutoDb2Msg[item.category]}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="pt-1">
                                <label className="text-slate-500 font-semibold block mb-1">komentar :</label>
                                <textarea
                                  rows={2}
                                  value={item.komentar}
                                  onChange={(e) => handleModalKomentarChange(item.category, e.target.value)}
                                  onBlur={() => flushModalPendingKomentar(item.category)}
                                  placeholder={`Ketik komentar ${item.category} untuk Copy WA...`}
                                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 resize-y"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

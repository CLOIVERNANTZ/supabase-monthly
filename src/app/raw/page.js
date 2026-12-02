"use client";

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { supabase2 } from '@/lib/supabase2';
import { Download, Search, Check, ChevronDown, ChevronLeft, ChevronRight, Filter, UserCheck, FileText, X, Wand2, Pencil, Trash2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatUIDate } from '@/utils/dateFormatter';
import { generateAutoDb2Note } from '@/utils/autoNoteDb2';

const MultiSelectDropdown = ({ title, options, selected, setSelected, search, setSearch, show, setShow, dropdownRef }) => (
  <div className="relative" ref={dropdownRef}>
    <div 
      onClick={() => setShow(!show)}
      className="flex justify-between items-center px-3 py-1.5 bg-white border border-slate-300 rounded-lg cursor-pointer hover:border-blue-400 shadow-sm min-w-[160px]"
    >
      <span className="text-xs font-bold text-slate-700 truncate mr-2">
        {selected.length === 0 
          ? `Semua ${title}` 
          : selected.length === options.length && options.length > 0 
            ? `Semua ${title}` 
            : selected.length === 1 
              ? (title === 'Periode' ? formatUIDate(selected[0]) : selected[0]) 
              : `${selected.length} ${title}`}
      </span>
      <ChevronDown className="w-3 h-3 text-slate-400" />
    </div>
    
    {show && (
      <div className="absolute top-full mt-1 left-0 w-64 bg-white border border-slate-200 rounded-xl shadow-lg z-20 overflow-hidden">
        {setSearch && (
          <div className="p-2 border-b border-slate-100 bg-slate-50">
            <div className="relative">
              <Search className="absolute left-2 top-2 w-3.5 h-3.5 text-slate-400" />
              <input 
                type="text" 
                placeholder="Cari..." 
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-7 pr-3 py-1.5 text-xs rounded border border-slate-200 focus:outline-none focus:border-blue-400"
              />
            </div>
          </div>
        )}
        <div className="max-h-60 overflow-y-auto p-1">
          <div 
            onClick={() => setSelected(selected.length === options.length ? [] : [...options])}
            className="flex items-center px-3 py-2 hover:bg-slate-50 cursor-pointer rounded text-xs border-b border-slate-100 mb-1"
          >
            <div className={`w-3.5 h-3.5 rounded border mr-2 flex items-center justify-center ${selected.length === options.length ? 'bg-blue-500 border-blue-500' : 'border-slate-300'}`}>
              {selected.length === options.length && <Check className="w-2.5 h-2.5 text-white" />}
            </div>
            <span className="font-bold text-slate-700">Pilih Semua</span>
          </div>
          
          {options.filter(o => !search || o.toLowerCase().includes(search.toLowerCase())).map((opt, i) => {
            const isSelected = selected.includes(opt);
            return (
              <div 
                key={i}
                onClick={() => {
                  if (isSelected) setSelected(selected.filter(o => o !== opt));
                  else setSelected([...selected, opt]);
                }}
                className="flex items-center px-3 py-2 hover:bg-slate-50 cursor-pointer rounded text-xs"
              >
                <div className={`w-3.5 h-3.5 rounded border mr-2 flex items-center justify-center ${isSelected ? 'bg-blue-500 border-blue-500' : 'border-slate-300'}`}>
                  {isSelected && <Check className="w-2.5 h-2.5 text-white" />}
                </div>
                <span className={isSelected ? 'font-bold text-slate-800' : 'text-slate-700'}>{title === 'Periode' ? formatUIDate(opt) : opt}</span>
              </div>
            )
          })}
        </div>
      </div>
    )}
  </div>
);

export default function RawDataPage() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  
  // Available filters based on DB
  const [availableOutlets, setAvailableOutlets] = useState([]);
  const [availablePeriods, setAvailablePeriods] = useState([]);
  const [outletSpvMap, setOutletSpvMap] = useState({});
  const [selectedSpv, setSelectedSpv] = useState('ALL');
  const allCategories = ['Listrik', 'PAM', 'Gas', 'FCU (WATER CHILLER)', 'Telp', 'Internet'];
  
  // Selected filters
  const [selectedOutlets, setSelectedOutlets] = useState([]);
  const [selectedCategories, setSelectedCategories] = useState([...allCategories]);
  const [selectedPeriods, setSelectedPeriods] = useState([]);
  const [isInitialized, setIsInitialized] = useState(false);
  
  // Search states for dropdowns
  const [outletSearch, setOutletSearch] = useState('');
  
  // Dropdown visibility
  const [showOutletDropdown, setShowOutletDropdown] = useState(false);
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);
  const [showPeriodDropdown, setShowPeriodDropdown] = useState(false);
  
  const outletRef = useRef(null);
  const categoryRef = useRef(null);
  const periodRef = useRef(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('outlet')) setSelectedOutlets([params.get('outlet')]);
      if (params.get('category')) setSelectedCategories([params.get('category')]);
      if (params.get('period')) setSelectedPeriods([params.get('period')]);
    }
    fetchMetadata().then(() => setIsInitialized(true));
    
    const handleClickOutside = (event) => {
      if (outletRef.current && !outletRef.current.contains(event.target)) setShowOutletDropdown(false);
      if (categoryRef.current && !categoryRef.current.contains(event.target)) setShowCategoryDropdown(false);
      if (periodRef.current && !periodRef.current.contains(event.target)) setShowPeriodDropdown(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (isInitialized) {
      const timer = setTimeout(() => {
        fetchData();
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [selectedOutlets, selectedCategories, selectedPeriods, isInitialized]);

  const sortOutletsLikeDashboard = (outletCodes, masterRows = []) => {
    const orderMap = {};
    const groupMap = {};
    const statusMap = {};

    masterRows.forEach(o => {
      let groups = o.custom_groups || [];
      if (typeof groups === 'string') {
        try { groups = JSON.parse(groups); } catch (e) { groups = []; }
      }
      groupMap[o.outlet_code] = Array.isArray(groups) ? groups : [];
      orderMap[o.outlet_code] = o.order_index ?? 9999;
      statusMap[o.outlet_code] = o.yang_masuk !== false;
    });

    const sortedBase = [...new Set(outletCodes)].sort((a, b) => {
      const orderA = orderMap[a] ?? 9999;
      const orderB = orderMap[b] ?? 9999;
      if (orderA !== orderB) return orderA - orderB;
      return a.localeCompare(b);
    });

    const active = sortedBase.filter(o => statusMap[o] !== false);
    const inactive = sortedBase.filter(o => statusMap[o] === false);

    const groupsOrder = ['LIFESTYLE', 'SG', 'SH'];
    const ordered = [];
    const added = new Set();

    groupsOrder.forEach(gName => {
      active.forEach(o => {
        if (!added.has(o) && (groupMap[o] || []).includes(gName)) {
          ordered.push(o);
          added.add(o);
        }
      });
    });

    active.forEach(o => {
      if (!added.has(o)) {
        ordered.push(o);
        added.add(o);
      }
    });

    inactive.forEach(o => {
      if (!added.has(o)) {
        ordered.push(o);
        added.add(o);
      }
    });

    return ordered;
  };

  const fetchMetadata = async () => {
    try {
      const [outletsRes, masterRes, periodsRes] = await Promise.all([
        supabase.from('a_utilities_outlets').select('outlet_code'),
        supabase.from('a_master_outlet').select('outlet_code, custom_groups, yang_masuk, order_index'),
        supabase.from('a_utilities_periods').select('upload_month'),
      ]);

      if (outletsRes.error) throw outletsRes.error;
      if (periodsRes.error) throw periodsRes.error;

      if (outletsRes.data) {
        const rawCodes = outletsRes.data.map(d => d.outlet_code).filter(Boolean);
        const orderedOutlets = sortOutletsLikeDashboard(rawCodes, masterRes.data || []);
        setAvailableOutlets(orderedOutlets);
      }

      if (periodsRes.data) {
        const periods = periodsRes.data.map(d => d.upload_month).sort((a, b) => b.localeCompare(a));
        setAvailablePeriods(periods);
      }

      // Fetch PIC SPV mapping from DB2
      if (supabase2) {
        const { data: usersData, error: usersErr } = await supabase2
          .from('users')
          .select('fullname, accessOutlets')
          .eq('role', 'SPV AP');

        if (!usersErr && usersData) {
          const spvMap = {};
          usersData.forEach(pic => {
            let assigned = [];
            try {
              assigned = typeof pic.accessOutlets === 'string' ? JSON.parse(pic.accessOutlets) : pic.accessOutlets;
            } catch (e) { assigned = []; }
            (assigned || []).forEach(o => {
              if (o) spvMap[String(o).trim().toUpperCase()] = pic.fullname;
            });
          });
          setOutletSpvMap(spvMap);
        }
      }
    } catch (error) {
      console.error('Error fetching metadata:', error);
    }
  };

  const spvNames = useMemo(() => {
    const names = new Set();
    let hasUnmapped = false;
    availableOutlets.forEach(o => {
      const spv = outletSpvMap[String(o).trim().toUpperCase()];
      if (spv) names.add(spv);
      else hasUnmapped = true;
    });
    const sorted = Array.from(names).sort((a, b) => a.localeCompare(b));
    if (hasUnmapped) sorted.push('Tanpa PIC');
    return sorted;
  }, [availableOutlets, outletSpvMap]);

  const navigableOutlets = useMemo(() => {
    if (selectedSpv === 'ALL') return availableOutlets;
    return availableOutlets.filter(o => {
      const spv = outletSpvMap[String(o).trim().toUpperCase()] || 'Tanpa PIC';
      return spv === selectedSpv;
    });
  }, [availableOutlets, outletSpvMap, selectedSpv]);

  const currentNavIndex = useMemo(() => {
    if (selectedOutlets.length !== 1) return -1;
    return navigableOutlets.indexOf(selectedOutlets[0]);
  }, [selectedOutlets, navigableOutlets]);

  const activeOutletSpv = useMemo(() => {
    if (selectedOutlets.length !== 1) return null;
    return outletSpvMap[String(selectedOutlets[0]).trim().toUpperCase()] || 'Tanpa PIC';
  }, [selectedOutlets, outletSpvMap]);

  const handlePrevOutlet = () => {
    if (navigableOutlets.length === 0) return;
    if (currentNavIndex === -1) {
      setSelectedOutlets([navigableOutlets[navigableOutlets.length - 1]]);
    } else if (currentNavIndex > 0) {
      setSelectedOutlets([navigableOutlets[currentNavIndex - 1]]);
    }
  };

  const handleNextOutlet = () => {
    if (navigableOutlets.length === 0) return;
    if (currentNavIndex === -1) {
      setSelectedOutlets([navigableOutlets[0]]);
    } else if (currentNavIndex < navigableOutlets.length - 1) {
      setSelectedOutlets([navigableOutlets[currentNavIndex + 1]]);
    }
  };

  const handleSpvChange = (newSpv) => {
    setSelectedSpv(newSpv);
    if (newSpv === 'ALL') return;
    const filteredForSpv = availableOutlets.filter(o => {
      const spv = outletSpvMap[String(o).trim().toUpperCase()] || 'Tanpa PIC';
      return spv === newSpv;
    });
    if (filteredForSpv.length > 0 && (selectedOutlets.length !== 1 || !filteredForSpv.includes(selectedOutlets[0]))) {
      setSelectedOutlets([filteredForSpv[0]]);
    }
  };

  // Left popup state (Status & Analisa from /analisa + M+1 + Blank + Komentar + WA PIC)
  const EXTRA_PICS = ['PIC 1', 'PIC 2', 'PIC 3'];
  const [showAnalisaPopup, setShowAnalisaPopup] = useState(false);
  const [popupLoading, setPopupLoading] = useState(false);
  const [popupItems, setPopupItems] = useState([]);
  const [popupSummaryNote, setPopupSummaryNote] = useState('');
  const [popupWaPic, setPopupWaPic] = useState('');
  const [popupUtilWaPics, setPopupUtilWaPics] = useState({});
  const [savingWaPic, setSavingWaPic] = useState(false);
  const [komentarDrafts, setKomentarDrafts] = useState({});
  const [komentarSaveStatus, setKomentarSaveStatus] = useState({}); // { [cat]: 'saving' | 'saved' | 'error' }
  const komentarTimersRef = useRef({});
  const pendingSaveRef = useRef({}); // { [cat]: { outlet, period, text } }

  const activePopupOutlet = selectedOutlets.length === 1 ? selectedOutlets[0] : null;
  const activePopupPeriod = useMemo(() => {
    if (selectedPeriods.length > 0) {
      return [...selectedPeriods].sort((a, b) => b.localeCompare(a))[0];
    }
    return availablePeriods[0] || null;
  }, [selectedPeriods, availablePeriods]);

  const persistKomentar = async (outlet, period, cat, text) => {
    if (!outlet || !period) return;
    const trimmed = String(text ?? '').trim();
    const catDB = `${cat}_KOMENTAR`;
    setKomentarSaveStatus(prev => ({ ...prev, [cat]: 'saving' }));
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
      setKomentarSaveStatus(prev => ({ ...prev, [cat]: 'saved' }));
    } catch (err) {
      console.error('Error saving komentar:', err);
      setKomentarSaveStatus(prev => ({ ...prev, [cat]: 'error' }));
    }
  };

  const flushPendingKomentar = (cat = null) => {
    const keys = cat ? [cat] : Object.keys(pendingSaveRef.current);
    keys.forEach(k => {
      if (komentarTimersRef.current[k]) {
        clearTimeout(komentarTimersRef.current[k]);
        delete komentarTimersRef.current[k];
      }
      const pending = pendingSaveRef.current[k];
      if (pending) {
        delete pendingSaveRef.current[k];
        persistKomentar(pending.outlet, pending.period, k, pending.text);
      }
    });
  };

  const handleKomentarChange = (cat, val) => {
    setKomentarDrafts(prev => ({ ...prev, [cat]: val }));
    if (!activePopupOutlet || !activePopupPeriod) return;

    pendingSaveRef.current[cat] = { outlet: activePopupOutlet, period: activePopupPeriod, text: val };
    setKomentarSaveStatus(prev => ({ ...prev, [cat]: 'saving' }));

    if (komentarTimersRef.current[cat]) {
      clearTimeout(komentarTimersRef.current[cat]);
    }
    komentarTimersRef.current[cat] = setTimeout(() => {
      const pending = pendingSaveRef.current[cat];
      delete komentarTimersRef.current[cat];
      if (pending) {
        delete pendingSaveRef.current[cat];
        persistKomentar(pending.outlet, pending.period, cat, pending.text);
      }
    }, 600);
  };

  const handleWaPicChange = async (newPic) => {
    if (!activePopupOutlet || !activePopupPeriod) return;
    setPopupWaPic(newPic);
    setSavingWaPic(true);
    try {
      const defaultSpv = outletSpvMap[String(activePopupOutlet).trim().toUpperCase()] || 'Tanpa PIC';
      if (!newPic || newPic === defaultSpv) {
        await supabase
          .from('a_utilities_notes')
          .delete()
          .match({ outlet_code: activePopupOutlet, upload_month: activePopupPeriod, category: 'WA_PIC' });
      } else {
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: activePopupOutlet, upload_month: activePopupPeriod, category: 'WA_PIC', note: newPic },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
      }
    } catch (err) {
      console.error('Error saving WA PIC:', err);
    } finally {
      setSavingWaPic(false);
    }
  };

  const handleUtilWaPicChange = async (cat, newPic) => {
    if (!activePopupOutlet || !activePopupPeriod) return;
    setPopupUtilWaPics(prev => ({ ...prev, [cat]: newPic }));
    const catDB = `${cat}_WA_PIC`;
    try {
      if (!newPic) {
        await supabase
          .from('a_utilities_notes')
          .delete()
          .match({ outlet_code: activePopupOutlet, upload_month: activePopupPeriod, category: catDB });
      } else {
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: activePopupOutlet, upload_month: activePopupPeriod, category: catDB, note: newPic },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
      }
    } catch (err) {
      console.error('Error saving utility WA PIC:', err);
    }
  };

  const [popupAutoDb2Loading, setPopupAutoDb2Loading] = useState({});
  const [popupAutoDb2Msg, setPopupAutoDb2Msg] = useState({});
  const [editingPopupAnalisis, setEditingPopupAnalisis] = useState(null); // { category, text }
  const [popupAnalisisSaving, setPopupAnalisisSaving] = useState({});

  const handleSavePopupAnalisis = async (cat, newText) => {
    if (!activePopupOutlet || !activePopupPeriod || !cat) return;
    const trimmed = String(newText ?? '').trim();
    setPopupAnalisisSaving(prev => ({ ...prev, [cat]: true }));
    try {
      if (!trimmed) {
        const { error } = await supabase
          .from('a_utilities_notes')
          .update({ note: '' })
          .match({ outlet_code: activePopupOutlet, upload_month: activePopupPeriod, category: cat });
        if (error) throw error;
        setPopupItems(prev => prev.map(it => it.category === cat ? { ...it, analisis: '' } : it));
      } else {
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: activePopupOutlet, upload_month: activePopupPeriod, category: cat, note: newText },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
        setPopupItems(prev => prev.map(it =>
          it.category === cat ? { ...it, analisis: newText, status: it.status || 'normal' } : it
        ));
      }
      setPopupAutoDb2Msg(prev => ({ ...prev, [cat]: '' }));
      setEditingPopupAnalisis(prev => (prev?.category === cat ? null : prev));
    } catch (err) {
      console.error('Error saving/deleting popup analisis:', err);
      setPopupAutoDb2Msg(prev => ({ ...prev, [cat]: `Gagal menyimpan analisis: ${err.message}` }));
    } finally {
      setPopupAnalisisSaving(prev => ({ ...prev, [cat]: false }));
    }
  };

  const handlePopupAutoDb2 = async (cat) => {
    if (!activePopupOutlet || !activePopupPeriod) return;
    const tMonth = activePopupPeriod.slice(0, 7);
    const [yy, mm] = tMonth.split('-').map(Number);
    const prevD = new Date(yy, mm - 2, 1);
    const cMonth = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}`;

    setPopupAutoDb2Loading(prev => ({ ...prev, [cat]: true }));
    setPopupAutoDb2Msg(prev => ({ ...prev, [cat]: '' }));
    try {
      const res = await generateAutoDb2Note({
        outlet: activePopupOutlet,
        category: cat,
        targetMonth: tMonth,
        compareMonth: cMonth,
      });
      if (res.ok) {
        const { error } = await supabase
          .from('a_utilities_notes')
          .upsert(
            { outlet_code: activePopupOutlet, upload_month: activePopupPeriod, category: cat, note: res.text },
            { onConflict: 'outlet_code,upload_month,category' }
          );
        if (error) throw error;
        setPopupItems(prev => prev.map(it =>
          it.category === cat ? { ...it, analisis: res.text, status: it.status || 'normal' } : it
        ));
        setPopupAutoDb2Msg(prev => ({ ...prev, [cat]: 'ok' }));
        setEditingPopupAnalisis(prev => (prev?.category === cat ? null : prev));
      } else {
        setPopupAutoDb2Msg(prev => ({ ...prev, [cat]: res.text }));
      }
    } catch (err) {
      console.error('Error popup Auto DB2:', err);
      setPopupAutoDb2Msg(prev => ({ ...prev, [cat]: `Gagal: ${err.message}` }));
    } finally {
      setPopupAutoDb2Loading(prev => ({ ...prev, [cat]: false }));
    }
  };

  useEffect(() => {
    if (!showAnalisaPopup) return;
    setPopupAutoDb2Msg({});
    setEditingPopupAnalisis(null);
    if (!activePopupOutlet || !activePopupPeriod) {
      setPopupItems([]);
      setPopupSummaryNote('');
      setPopupWaPic('');
      setKomentarDrafts({});
      return;
    }

    let cancelled = false;
    const fetchPopupAnalisa = async () => {
      setPopupLoading(true);
      setKomentarSaveStatus({});
      try {
        const [yy, mm] = activePopupPeriod.slice(0, 7).split('-').map(Number);
        const prevD = new Date(yy, mm - 2, 1);
        const prevPeriod = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}-01`;

        const [notesRes, prevNotesRes, m1Res, blankRes, rawRes, prevRawRes] = await Promise.all([
          supabase
            .from('a_utilities_notes')
            .select('category, note, manual_amount, color')
            .eq('outlet_code', activePopupOutlet)
            .eq('upload_month', activePopupPeriod),
          supabase
            .from('a_utilities_notes')
            .select('category, manual_amount')
            .eq('outlet_code', activePopupOutlet)
            .eq('upload_month', prevPeriod),
          supabase
            .from('a_utilities_mplus1')
            .select('category')
            .eq('outlet_code', activePopupOutlet)
            .eq('is_active', true),
          supabase
            .from('a_utilities_master_blank')
            .select('category')
            .eq('outlet_code', activePopupOutlet),
          supabase
            .from('a_utilities_raw')
            .select('category, debit_amount, credit_amount')
            .eq('outlet_code', activePopupOutlet)
            .eq('upload_month', activePopupPeriod),
          supabase
            .from('a_utilities_raw')
            .select('category, debit_amount, credit_amount')
            .eq('outlet_code', activePopupOutlet)
            .eq('upload_month', prevPeriod),
        ]);

        if (cancelled) return;

        const notesMap = {};
        const manualMap = {};
        (notesRes.data || []).forEach(n => {
          if (n.note) notesMap[n.category] = n.note;
          if (n.manual_amount !== undefined && n.manual_amount !== null) {
            manualMap[n.category] = Number(n.manual_amount);
          }
        });

        const prevManualMap = {};
        (prevNotesRes.data || []).forEach(n => {
          if (n.manual_amount !== undefined && n.manual_amount !== null) {
            prevManualMap[n.category] = Number(n.manual_amount);
          }
        });

        const m1Set = new Set((m1Res.data || []).map(d => d.category));
        const blankSet = new Set((blankRes.data || []).map(d => d.category));

        const rawTotals = {};
        (rawRes.data || []).forEach(r => {
          rawTotals[r.category] = (rawTotals[r.category] || 0) + (r.debit_amount || 0) - (r.credit_amount || 0);
        });

        const prevRawTotals = {};
        (prevRawRes.data || []).forEach(r => {
          prevRawTotals[r.category] = (prevRawTotals[r.category] || 0) + (r.debit_amount || 0) - (r.credit_amount || 0);
        });

        const primaryCats = ['Listrik', 'PAM'];
        const extraCats = ['Gas', 'FCU (WATER CHILLER)', 'Telp', 'Internet'];

        const drafts = {};
        const utilPics = {};
        const buildItem = (cat) => {
          const isM1 = m1Set.has(cat);
          const isBlank = blankSet.has(cat);
          const analisis = notesMap[cat] || '';
          const komentar = notesMap[`${cat}_KOMENTAR`] || '';
          const current = manualMap[cat] != null ? manualMap[cat] : (rawTotals[cat] || 0);
          const prev = prevManualMap[cat] != null ? prevManualMap[cat] : (prevRawTotals[cat] || 0);
          const diff = current - prev;
          const pct = prev > 0 ? (diff / prev) * 100 : (diff > 0 ? 100 : 0);
          const hasData = current > 0 || prev > 0;

          let status = '';
          if (isM1) status = 'M+1';
          else if (isBlank) status = 'Blank';
          else if (hasData || analisis || komentar) status = 'normal';

          drafts[cat] = komentar;
          if (notesMap[`${cat}_WA_PIC`]) utilPics[cat] = notesMap[`${cat}_WA_PIC`];
          return {
            category: cat,
            status,
            analisis,
            current,
            prev,
            diff,
            pct,
            doneStatus: notesMap[`${cat}_STATUS`] === 'DONE',
            hasAnyInfo: isM1 || isBlank || hasData || Boolean(analisis) || Boolean(komentar),
          };
        };

        const items = primaryCats.map(buildItem);
        extraCats.forEach(cat => {
          const item = buildItem(cat);
          if (item.hasAnyInfo) items.push(item);
        });

        const defaultSpv = outletSpvMap[String(activePopupOutlet).trim().toUpperCase()] || 'Tanpa PIC';
        setPopupWaPic(notesMap['WA_PIC'] || defaultSpv);
        setPopupUtilWaPics(utilPics);
        setKomentarDrafts(drafts);
        setPopupItems(items);
        setPopupSummaryNote(notesMap['SUMMARY'] || '');
      } catch (err) {
        console.error('Error fetching popup analisa:', err);
        if (!cancelled) {
          setPopupItems([]);
          setPopupSummaryNote('');
          setKomentarDrafts({});
        }
      } finally {
        if (!cancelled) setPopupLoading(false);
      }
    };

    fetchPopupAnalisa();
    return () => {
      cancelled = true;
      flushPendingKomentar();
    };
  }, [showAnalisaPopup, activePopupOutlet, activePopupPeriod, outletSpvMap]);

  const fetchData = async () => {
    setLoading(true);
    try {
      let query = supabase.from('a_utilities_raw').select('*');
      
      if (selectedOutlets.length > 0) {
        query = query.in('outlet_code', selectedOutlets);
      }
      
      if (selectedCategories.length > 0) {
        query = query.in('category', selectedCategories);
      }
      
      if (selectedPeriods.length > 0) {
        query = query.in('upload_month', selectedPeriods);
      }
      
      // Limit to avoid crashing browser if too much data, order descending
      const { data: rawData, error } = await query.order('upload_month', { ascending: false }).limit(50000);
      
      if (error) throw error;
      setData(rawData || []);
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  };

  const exportExcel = () => {
    if (data.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Raw Data');
    XLSX.writeFile(wb, `Export_RawData.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-slate-800 font-black text-lg">
            <Filter className="w-5 h-5 text-blue-600" /> Eksplorasi Raw Data
          </div>
          <button onClick={exportExcel} className="flex items-center gap-2 px-3 py-1.5 bg-green-50 text-green-700 hover:bg-green-100 rounded-lg text-sm font-bold transition-colors">
            <Download className="w-4 h-4" /> Export Excel
          </button>
        </div>
        
        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100">
          <MultiSelectDropdown 
            title="Periode" 
            options={availablePeriods} 
            selected={selectedPeriods} 
            setSelected={setSelectedPeriods} 
            show={showPeriodDropdown} 
            setShow={setShowPeriodDropdown} 
            dropdownRef={periodRef} 
          />
          <MultiSelectDropdown 
            title="Outlet" 
            options={navigableOutlets} 
            selected={selectedOutlets} 
            setSelected={setSelectedOutlets} 
            search={outletSearch} 
            setSearch={setOutletSearch} 
            show={showOutletDropdown} 
            setShow={setShowOutletDropdown} 
            dropdownRef={outletRef} 
          />
          <MultiSelectDropdown 
            title="Utilitas" 
            options={allCategories} 
            selected={selectedCategories} 
            setSelected={setSelectedCategories} 
            show={showCategoryDropdown} 
            setShow={setShowCategoryDropdown} 
            dropdownRef={categoryRef} 
          />

          {/* Navigasi Prev/Next Outlet (Urutan Dashboard) & Filter PIC SPV */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 shadow-sm">
              <UserCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <select
                value={selectedSpv}
                onChange={(e) => handleSpvChange(e.target.value)}
                className="text-xs font-bold text-slate-700 bg-transparent focus:outline-none cursor-pointer"
                title="Filter urutan Next/Prev berdasarkan PIC SPV"
              >
                <option value="ALL">Semua SPV ({availableOutlets.length})</option>
                {spvNames.map(spv => (
                  <option key={spv} value={spv}>
                    SPV: {spv} ({availableOutlets.filter(o => (outletSpvMap[String(o).trim().toUpperCase()] || 'Tanpa PIC') === spv).length})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center bg-white border border-slate-300 rounded-lg shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={handlePrevOutlet}
                disabled={navigableOutlets.length === 0 || currentNavIndex === 0}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed border-r border-slate-200 transition-colors cursor-pointer"
                title="Outlet Sebelumnya (Urutan Dashboard)"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>

              <div className="px-2.5 py-1 flex items-center gap-2 bg-slate-50/80 text-xs">
                <span className="font-bold text-slate-700 tabular-nums">
                  {currentNavIndex >= 0 ? `${currentNavIndex + 1}/${navigableOutlets.length}` : `-/${navigableOutlets.length}`}
                </span>
                {activeOutletSpv && (
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px] whitespace-nowrap">
                    SPV: {activeOutletSpv}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleNextOutlet}
                disabled={navigableOutlets.length === 0 || (currentNavIndex >= 0 && currentNavIndex >= navigableOutlets.length - 1)}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed border-l border-slate-200 transition-colors cursor-pointer"
                title="Outlet Berikutnya (Urutan Dashboard)"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAnalisaPopup(prev => !prev)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border shadow-sm transition-colors cursor-pointer ${
                showAnalisaPopup
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
              }`}
              title="Buka/Tutup Pop-up Status & Analisa di sebelah kiri"
            >
              <FileText className="w-3.5 h-3.5" />
              Status & Analisa
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
        {loading ? (
          <div className="py-20 flex items-center justify-center text-slate-500">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mr-3"></div>
            Memuat data...
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[600px]">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="px-3 py-3 text-left text-xs font-bold text-slate-700 uppercase">Periode</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-slate-700 uppercase">Trx Date</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-slate-700 uppercase">Outlet</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-slate-700 uppercase">Kategori</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-slate-700 uppercase">Journal</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-slate-700 uppercase">Account</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-slate-700 uppercase">Description</th>
                  <th className="px-3 py-3 text-right text-xs font-bold text-slate-700 uppercase">Debit</th>
                  <th className="px-3 py-3 text-right text-xs font-bold text-slate-700 uppercase">Credit</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-slate-700 uppercase">Reference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {data.length === 0 ? (
                  <tr>
                    <td colSpan="10" className="px-4 py-10 text-center text-slate-500">Tidak ada data sesuai filter.</td>
                  </tr>
                ) : data.map((d, i) => (
                  <tr key={i} className="hover:bg-slate-50 transition-colors">
                    <td className="px-3 py-2 whitespace-nowrap text-blue-700 font-bold bg-blue-50/30 border-r border-slate-100">
                      {formatUIDate(d.upload_month)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-500 font-medium">{formatUIDate(d.trx_date)}</td>
                    <td className="px-3 py-2 whitespace-nowrap font-black text-slate-800">{d.outlet_code}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded text-xs border border-indigo-100 font-bold">{d.category}</span>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-700 font-medium text-xs">{d.journal_entry}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-600 text-xs">{d.account_number}</td>
                    <td className="px-3 py-2 text-slate-600 text-xs min-w-[150px] whitespace-normal break-words">{d.account_description}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-right text-slate-700 font-bold">{d.debit_amount?.toLocaleString('id-ID')}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-right text-slate-700">{d.credit_amount?.toLocaleString('id-ID')}</td>
                    <td className="px-3 py-2 text-slate-500 text-xs min-w-[200px] whitespace-normal break-words">{d.reference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Left Pop-up Status & Analisa */}
      {showAnalisaPopup && (
        <div className="fixed left-4 top-20 z-50 w-[370px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-6rem)] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
          <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-sm tracking-wide truncate">
                  {activePopupOutlet || 'Belum Pilih 1 Outlet'}
                </span>
                {activeOutletSpv && (
                  <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-200 border border-blue-400/30 text-[10px] font-bold whitespace-nowrap">
                    SPV: {activeOutletSpv}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                Periode: {activePopupPeriod ? formatUIDate(activePopupPeriod) : '-'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                flushPendingKomentar();
                setShowAnalisaPopup(false);
              }}
              className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              title="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {activePopupOutlet && (
            <div className="px-4 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-600 shrink-0">Kirim WA ke:</span>
              <select
                value={popupWaPic || activeOutletSpv || 'Tanpa PIC'}
                onChange={(e) => handleWaPicChange(e.target.value)}
                disabled={savingWaPic}
                className="flex-1 bg-white border border-slate-300 rounded-md px-2 py-1 text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {activeOutletSpv && activeOutletSpv !== 'Tanpa PIC' && (
                  <option value={activeOutletSpv}>{activeOutletSpv} (Default SPV)</option>
                )}
                {EXTRA_PICS.map(pic => (
                  <option key={pic} value={pic}>{pic}</option>
                ))}
                {spvNames
                  .filter(s => s !== 'Tanpa PIC' && s !== activeOutletSpv && !EXTRA_PICS.includes(s))
                  .map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                <option value="Tanpa PIC">Tanpa PIC</option>
              </select>
            </div>
          )}

          <div className="p-4 overflow-y-auto space-y-3 bg-slate-50/60">
            {!activePopupOutlet ? (
              <div className="text-xs text-slate-500 py-6 text-center bg-white rounded-xl border border-slate-200 p-4">
                Pilih tepat <b>1 outlet</b> (atau gunakan tombol <b>Prev / Next</b>) untuk melihat status dan catatan analisa.
              </div>
            ) : popupLoading ? (
              <div className="py-8 flex items-center justify-center text-xs text-slate-500">
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-blue-600 mr-2"></div>
                Memuat status & analisa...
              </div>
            ) : (
              <>
                {popupItems.map((item) => {
                  const saveStat = komentarSaveStatus[item.category];
                  const utilPic = popupUtilWaPics[item.category] || '';
                  const outletPic = popupWaPic || activeOutletSpv || 'Tanpa PIC';
                  return (
                    <div key={item.category} className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5 pb-1.5 border-b border-slate-100">
                        <div className="flex items-center gap-1.5">
                          <span className="font-black text-xs text-slate-800">{item.category}</span>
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
                              onClick={() => handlePopupAutoDb2(item.category)}
                              disabled={Boolean(popupAutoDb2Loading[item.category])}
                              className="px-1.5 py-0.5 bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold rounded shadow-sm flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer"
                              title={`Auto-generate analisis ${item.category} dari DB2`}
                            >
                              <Wand2 className={`w-2.5 h-2.5 ${popupAutoDb2Loading[item.category] ? 'animate-spin' : ''}`} />
                              {popupAutoDb2Loading[item.category] ? '...' : 'Auto DB2'}
                            </button>
                          )}
                          <select
                            value={utilPic}
                            onChange={(e) => handleUtilWaPicChange(item.category, e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 text-[10px] font-bold text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer max-w-[140px]"
                            title={`Pilih PIC khusus ${item.category}`}
                          >
                            <option value="">Ikut Outlet ({outletPic})</option>
                            {EXTRA_PICS.map(pic => (
                              <option key={pic} value={pic}>{pic}</option>
                            ))}
                            {spvNames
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
                            {editingPopupAnalisis?.category === item.category ? (
                              <div className="space-y-1.5">
                                <textarea
                                  rows={2}
                                  autoFocus
                                  value={editingPopupAnalisis.text}
                                  onChange={(e) => setEditingPopupAnalisis(prev => ({ ...prev, text: e.target.value }))}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setEditingPopupAnalisis(null);
                                    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                      e.preventDefault();
                                      handleSavePopupAnalisis(item.category, editingPopupAnalisis.text);
                                    }
                                  }}
                                  placeholder={`Ketik analisis ${item.category}...`}
                                  className="w-full px-2 py-1 text-xs bg-white border border-blue-400 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 resize-y"
                                />
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleSavePopupAnalisis(item.category, editingPopupAnalisis.text)}
                                    disabled={Boolean(popupAnalisisSaving[item.category])}
                                    className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold rounded flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer"
                                  >
                                    <Check className="w-2.5 h-2.5" />
                                    {popupAnalisisSaving[item.category] ? 'Menyimpan...' : 'Simpan'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingPopupAnalisis(null)}
                                    disabled={Boolean(popupAnalisisSaving[item.category])}
                                    className="px-2 py-0.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold rounded transition-colors cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  onClick={() => setEditingPopupAnalisis({ category: item.category, text: item.analisis || '' })}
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
                                    onClick={() => setEditingPopupAnalisis({ category: item.category, text: item.analisis || '' })}
                                    className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                                    title="Edit analisis"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  {item.analisis && (
                                    <button
                                      type="button"
                                      onClick={() => handleSavePopupAnalisis(item.category, '')}
                                      disabled={Boolean(popupAnalisisSaving[item.category])}
                                      className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors disabled:opacity-50 cursor-pointer"
                                      title="Hapus analisis"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                            {popupAutoDb2Msg[item.category] && popupAutoDb2Msg[item.category] !== 'ok' && (
                              <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                                {popupAutoDb2Msg[item.category]}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="pt-1">
                          <label className="text-slate-500 font-semibold block mb-1">komentar :</label>
                          <textarea
                            rows={2}
                            value={komentarDrafts[item.category] ?? ''}
                            onChange={(e) => handleKomentarChange(item.category, e.target.value)}
                            onBlur={() => flushPendingKomentar(item.category)}
                            placeholder={`Ketik komentar ${item.category} untuk Copy WA...`}
                            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 resize-y"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}

                {popupSummaryNote && (
                  <div className="bg-amber-50 rounded-xl border border-amber-200 p-3 text-xs">
                    <div className="font-bold text-amber-800 mb-1">Catatan Ringkasan Outlet</div>
                    <div className="text-amber-900 whitespace-pre-wrap break-words">{popupSummaryNote}</div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { supabase2 } from '@/lib/supabase2';
import { Download, Search, Check, ChevronDown, ChevronLeft, ChevronRight, Filter, UserCheck } from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatUIDate } from '@/utils/dateFormatter';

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
    </div>
  );
}

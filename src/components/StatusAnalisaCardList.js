"use client";

import React from 'react';
import { Check, Wand2, Pencil, Trash2 } from 'lucide-react';

/**
 * Shared utility card list for "Status & Analisa" panels in /analisa and /raw.
 * Supports per-utility WA PIC override, Auto DB2 generation, inline edit/delete
 * of analisis, and debounced komentar editing.
 */
export default function StatusAnalisaCardList({
  items = [],
  outletWaPic = 'Tanpa PIC',
  getUtilWaPic = () => '',
  extraPics = [],
  spvNames = [],
  onUtilWaPicChange,
  saveStatusMap = {},
  autoDb2LoadingMap = {},
  autoDb2MsgMap = {},
  onAutoDb2,
  editingAnalisis = null,
  setEditingAnalisis,
  analisisSavingMap = {},
  onSaveAnalisis,
  getKomentarValue = (item) => item.komentar ?? '',
  onKomentarChange,
  onKomentarBlur,
  activeRawCategory = null,
  onSelectRawCategory = null,
  gridClassName = 'space-y-3',
}) {
  return (
    <div className={gridClassName}>
      {items.map((item) => {
        const saveStat = saveStatusMap[item.category];
        const utilWaPic = getUtilWaPic(item.category) || '';
        const isActiveCat = Boolean(activeRawCategory && item.category === activeRawCategory);
        const isEditingThis = editingAnalisis?.category === item.category;

        return (
          <div
            key={item.category}
            className={`bg-white rounded-xl border p-3 shadow-sm ${
              isActiveCat ? 'border-blue-400 ring-1 ring-blue-200' : 'border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 pb-1.5 border-b border-slate-100">
              <div className="flex items-center gap-1.5">
                {onSelectRawCategory ? (
                  <button
                    type="button"
                    onClick={() => onSelectRawCategory(item.category)}
                    className="flex items-center gap-1.5 font-black text-xs text-slate-800 hover:text-blue-600 transition-colors cursor-pointer"
                    title={`Tampilkan Raw Data ${item.category}`}
                  >
                    <span className="underline decoration-dotted underline-offset-2">{item.category}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                        isActiveCat ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {isActiveCat ? 'Raw Aktif' : 'Lihat Raw'}
                    </span>
                  </button>
                ) : (
                  <span className="font-black text-xs text-slate-800">{item.category}</span>
                )}
                {item.doneStatus && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                    DONE
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {saveStat === 'saving' && (
                  <span className="text-[10px] text-amber-600 font-semibold">Menyimpan...</span>
                )}
                {saveStat === 'saved' && (
                  <span className="text-[10px] text-emerald-600 font-semibold">Tersimpan ✓</span>
                )}
                {saveStat === 'error' && (
                  <span className="text-[10px] text-red-600 font-semibold">Gagal</span>
                )}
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
                    onClick={() => onAutoDb2(item.category)}
                    disabled={Boolean(autoDb2LoadingMap[item.category])}
                    className={`px-1.5 py-0.5 text-white text-[10px] font-bold rounded shadow-sm flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer ${
                      item.status === 'M+1'
                        ? 'bg-pink-600 hover:bg-pink-700'
                        : 'bg-blue-600 hover:bg-blue-700'
                    }`}
                    title={
                      item.status === 'M+1'
                        ? `Auto-generate analisis ${item.category} M+1 dari DB2 (bulan lalu vs 2 bulan lalu)`
                        : `Auto-generate analisis ${item.category} dari DB2 (current vs bulan lalu)`
                    }
                  >
                    <Wand2 className={`w-2.5 h-2.5 ${autoDb2LoadingMap[item.category] ? 'animate-spin' : ''}`} />
                    {autoDb2LoadingMap[item.category] ? '...' : item.status === 'M+1' ? 'Auto DB2 (M+1)' : 'Auto DB2'}
                  </button>
                )}
                <select
                  value={utilWaPic}
                  onChange={(e) => onUtilWaPicChange(item.category, e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 text-[10px] font-bold text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer max-w-[140px]"
                  title={`Pilih PIC khusus ${item.category}`}
                >
                  <option value="">Ikut Outlet ({outletWaPic})</option>
                  {extraPics.map(pic => (
                    <option key={pic} value={pic}>{pic}</option>
                  ))}
                  {spvNames
                    .filter(s => s !== 'Tanpa PIC' && !extraPics.includes(s))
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
                  {isEditingThis ? (
                    <div className="space-y-1.5">
                      <textarea
                        rows={2}
                        autoFocus
                        value={editingAnalisis.text}
                        onChange={(e) => setEditingAnalisis(prev => ({ ...prev, text: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setEditingAnalisis(null);
                          } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                            e.preventDefault();
                            onSaveAnalisis(item.category, editingAnalisis.text);
                          }
                        }}
                        placeholder={`Ketik analisis ${item.category}...`}
                        className="w-full px-2 py-1 text-xs bg-white border border-blue-400 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 resize-y text-blue-700 font-medium placeholder:text-slate-400"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSaveAnalisis(item.category, editingAnalisis.text)}
                          disabled={Boolean(analisisSavingMap[item.category])}
                          className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold rounded flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-2.5 h-2.5" />
                          {analisisSavingMap[item.category] ? 'Menyimpan...' : 'Simpan'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingAnalisis(null)}
                          disabled={Boolean(analisisSavingMap[item.category])}
                          className="px-2 py-0.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold rounded transition-colors cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <span
                        onClick={() => setEditingAnalisis({ category: item.category, text: item.analisis || '' })}
                        className={`whitespace-pre-wrap break-words flex-1 min-w-0 rounded px-1 -mx-1 transition-colors cursor-pointer hover:bg-slate-100 ${
                          item.analisis ? 'text-blue-700 font-medium' : 'text-slate-400 italic'
                        }`}
                        title="Klik untuk edit analisis"
                      >
                        {item.analisis || '(Kosong)'}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingAnalisis({ category: item.category, text: item.analisis || '' })}
                          className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                          title="Edit analisis"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        {item.analisis && (
                          <button
                            type="button"
                            onClick={() => onSaveAnalisis(item.category, '')}
                            disabled={Boolean(analisisSavingMap[item.category])}
                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors disabled:opacity-50 cursor-pointer"
                            title="Hapus analisis"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {autoDb2MsgMap[item.category] && autoDb2MsgMap[item.category] !== 'ok' && (
                    <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                      {autoDb2MsgMap[item.category]}
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-1">
                <label className="text-slate-500 font-semibold block mb-1">komentar :</label>
                <textarea
                  rows={2}
                  value={getKomentarValue(item)}
                  onChange={(e) => onKomentarChange(item.category, e.target.value)}
                  onBlur={() => onKomentarBlur(item.category)}
                  placeholder={`Ketik komentar ${item.category} untuk Copy WA...`}
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 resize-y text-blue-700 font-medium placeholder:text-slate-400"
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

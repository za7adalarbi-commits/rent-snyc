'use client';

import { useMemo, useState } from 'react';
import { Check, Edit3, XCircle, Plus, Trash2, BookOpen, Ban } from 'lucide-react';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';
import type { CarMappingStatus } from '@/core/types';
import { evaluateCarMappings, suggestCarMatches } from '@/core/matching';
import { CAR_MAPPING_STATUS_AR } from '@/core/syncEngine';

interface CarMatchingViewProps {
  state: CloudWorkspaceSnapshot;
  onConfirmCar: (
    maqamCarId: string,
    rgCarId: string,
    confidenceScore: number,
    matchReason: string
  ) => void;
  onRejectCar: (maqamCarId: string) => void;
  onCancelCar: (maqamCarId: string) => void;
  onUpdateAliases: (side: 'maqam' | 'rg', carId: string, aliases: string[]) => void;
  onAddSynonym: (canonical: string, aliases: string[]) => void;
  onRemoveSynonym: (id: string) => void;
}

const ALL_STATUSES: CarMappingStatus[] = [
  'Matched',
  'Possible Match',
  'Needs Review',
  'Conflict',
  'Unmatched',
];

export function CarMatchingView({
  state,
  onConfirmCar,
  onRejectCar,
  onCancelCar,
  onUpdateAliases,
  onAddSynonym,
  onRemoveSynonym,
}: CarMatchingViewProps) {
  const [selectedRgByCar, setSelectedRgByCar] = useState<Record<string, string>>({});
  const [editingCarId, setEditingCarId] = useState<string | null>(null);
  const [aliasDraftByCar, setAliasDraftByCar] = useState<Record<string, string>>({});
  const [filterStatus, setFilterStatus] = useState<'all' | CarMappingStatus>('all');
  const [searchText, setSearchText] = useState('');

  const [synCanonical, setSynCanonical] = useState('');
  const [synAliases, setSynAliases] = useState('');

  const evaluatedRows = useMemo(
    () =>
      evaluateCarMappings(
        state.maqamCars,
        state.rgCars,
        state.carMappings,
        state.synonyms
      ),
    [state.maqamCars, state.rgCars, state.carMappings, state.synonyms]
  );

  const statusCounts = useMemo(() => {
    const counts: Record<CarMappingStatus, number> = {
      Matched: 0,
      'Possible Match': 0,
      'Needs Review': 0,
      Conflict: 0,
      Unmatched: 0,
    };
    for (const row of evaluatedRows) {
      counts[row.status]++;
    }
    return counts;
  }, [evaluatedRows]);

  const filteredRows = evaluatedRows.filter((row) => {
    if (filterStatus !== 'all' && row.status !== filterStatus) return false;
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      const targetName = (row.existingMapping?.rgCarName || row.bestSuggestion?.rgCar.name || '').toLowerCase();
      return (
        row.maqamCar.name.toLowerCase().includes(q) ||
        targetName.includes(q) ||
        (row.maqamCar.brand || '').toLowerCase().includes(q) ||
        (row.maqamCar.model || '').toLowerCase().includes(q) ||
        (row.maqamCar.category || '').toLowerCase().includes(q) ||
        (row.maqamCar.modelYear || '').includes(q)
      );
    }
    return true;
  });

  const handleAddSynonym = (e: React.FormEvent) => {
    e.preventDefault();
    const aliases = synAliases
      .split(/[,،]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!synCanonical.trim() || aliases.length === 0) return;
    onAddSynonym(synCanonical.trim(), aliases);
    setSynCanonical('');
    setSynAliases('');
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-lg font-bold text-slate-900">
              محرك مطابقة السيارات (Car Mapping Engine — 5 حالات)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              يقارن المعرف الرسمي، الفرع والشركة، الماركة، الموديل، سنة الموديل، والفئة والمواصفات. يُمنع تحديث مخزون أي سيارة غير مؤكدة أو بها تعارض (Conflict) حتى الاعتماد اليدوي.
            </p>
          </div>

          <input
            type="search"
            aria-label="بحث باسم السيارة أو الموديل"
            placeholder="ابحث بالاسم أو الماركة أو السنة..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </div>

        {/* 5-State Filter Strip */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1.5" role="group" aria-label="تصفية حسب حالة المطابقة">
          <button
            type="button"
            onClick={() => setFilterStatus('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
              filterStatus === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            الكل ({evaluatedRows.length})
          </button>
          {ALL_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                filterStatus === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {CAR_MAPPING_STATUS_AR[st]} ({statusCounts[st]})
            </button>
          ))}
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[1020px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">سيارة المقام (المصدر)</th>
                <th className="px-4 py-3">الماركة / السنة / الفئة</th>
                <th className="px-4 py-3">سيارة Rental Gate المقابلة (الهدف)</th>
                <th className="px-4 py-3">الحالة (5 حالات)</th>
                <th className="px-4 py-3">الاعتماد والرفض</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.map((row) => {
                const mc = row.maqamCar;
                const existing = row.existingMapping;
                const isConfirmed = row.status === 'Matched' && Boolean(existing?.confirmed);
                const isEditing = !isConfirmed || editingCarId === mc.id;
                const suggestions = suggestCarMatches(mc, state.rgCars, state.synonyms);
                const topSuggestion = row.bestSuggestion;

                const selectedRgId =
                  selectedRgByCar[mc.id] ?? existing?.rgCarId ?? topSuggestion?.rgCar.id ?? '';
                const matchedSuggestion = suggestions.find((s) => s.rgCar.id === selectedRgId);

                return (
                  <tr key={mc.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 align-top">
                      <div className="font-semibold text-slate-900">{mc.name}</div>
                      <div className="mt-0.5 font-mono text-xs text-slate-500">
                        {mc.id} {mc.branchName ? `· ${mc.branchName}` : ''}
                      </div>
                      <div className="mt-2">
                        <input
                          type="text"
                          aria-label={`أسماء بديلة لـ ${mc.name}`}
                          placeholder="أسماء بديلة مفصولة بفاصلة..."
                          value={
                            aliasDraftByCar[mc.id] !== undefined
                              ? aliasDraftByCar[mc.id]
                              : (mc.aliases || []).join('، ')
                          }
                          onChange={(e) =>
                            setAliasDraftByCar((prev) => ({ ...prev, [mc.id]: e.target.value }))
                          }
                          onBlur={() => {
                            if (aliasDraftByCar[mc.id] !== undefined) {
                              const parsed = aliasDraftByCar[mc.id]
                                .split(/[,،]/)
                                .map((s) => s.trim())
                                .filter(Boolean);
                              onUpdateAliases('maqam', mc.id, parsed);
                            }
                          }}
                          className="w-48 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
                        />
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top text-xs text-slate-700">
                      <div className="font-semibold text-slate-900">
                        {mc.brand || '—'} {mc.model || ''}
                      </div>
                      <div className="mt-0.5 font-mono tabular-nums text-slate-600">
                        {mc.modelYear || '—'} · {mc.category || '—'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      {isEditing ? (
                        <div className="space-y-1.5">
                          <select
                            aria-label={`اختر سيارة Rental Gate المقابلة لـ ${mc.name}`}
                            value={selectedRgId}
                            onChange={(e) =>
                              setSelectedRgByCar((prev) => ({ ...prev, [mc.id]: e.target.value }))
                            }
                            className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                          >
                            <option value="">— اختر السيارة المقابلة يدوياً —</option>
                            {state.rgCars.map((rc) => (
                              <option key={rc.id} value={rc.id}>
                                {rc.name} ({rc.modelYear || 'بدون سنة'} · {rc.category || '—'})
                              </option>
                            ))}
                          </select>

                          <div className="text-xs leading-relaxed text-slate-600">{row.reason}</div>
                          {row.conflictDetail && (
                            <div className="text-xs font-semibold text-red-700">{row.conflictDetail}</div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold text-slate-900">{existing?.rgCarName}</div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            <span className="font-mono">{existing?.rgCarId}</span> · سنة{' '}
                            {existing?.rgYear || '—'} · {existing?.matchReason}
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div
                        className={`text-xs font-bold ${
                          row.status === 'Matched'
                            ? 'text-emerald-700'
                            : row.status === 'Conflict'
                              ? 'text-red-700'
                              : row.status === 'Possible Match'
                                ? 'text-teal-700'
                                : 'text-amber-700'
                        }`}
                      >
                        {CAR_MAPPING_STATUS_AR[row.status]}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {row.allowedForSync ? 'مسموح بالتحديث' : 'موقوف للحماية'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-wrap items-center gap-1.5 whitespace-nowrap">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              disabled={!selectedRgId}
                              onClick={() => {
                                onConfirmCar(
                                  mc.id,
                                  selectedRgId,
                                  matchedSuggestion?.score ?? 100,
                                  matchedSuggestion?.reason ?? 'اعتماد يدوي من المستخدم'
                                );
                                setEditingCarId(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              اعتماد
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onRejectCar(mc.id);
                                setEditingCarId(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                              رفض
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRgByCar((prev) => ({
                                  ...prev,
                                  [mc.id]: existing?.rgCarId || '',
                                }));
                                setEditingCarId(mc.id);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              تعديل
                            </button>
                            <button
                              type="button"
                              onClick={() => onCancelCar(mc.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              إلغاء
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Synonym Dictionary Management */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
          <BookOpen className="h-5 w-5 text-teal-700" aria-hidden="true" />
          <div>
            <h3 className="text-base font-bold text-slate-900">قاموس مرادفات أسماء السيارات (عربي / إنجليزي)</h3>
            <p className="text-xs text-slate-500">
              يرفع دقة اقتراحات المطابقة بين الأسماء العربية والإنجليزية (مثل Camry ⇄ كامري).
            </p>
          </div>
        </div>

        <form onSubmit={handleAddSynonym} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            aria-label="الاسم المرجعي للمرادف"
            placeholder="الاسم المرجعي (مثل: sonata)"
            value={synCanonical}
            onChange={(e) => setSynCanonical(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 sm:w-56 focus:border-teal-600 focus:outline-none"
          />
          <input
            type="text"
            aria-label="قائمة المرادفات"
            placeholder="المرادفات مفصولة بفاصلة (مثل: سوناتا، سوناته، sonata)"
            value={synAliases}
            onChange={(e) => setSynAliases(e.target.value)}
            required
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            إضافة مرادف
          </button>
        </form>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {state.synonyms.map((syn) => (
            <div
              key={syn.id}
              className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <span className="font-mono font-semibold text-slate-900">{syn.canonical}</span>
                <span className="mx-1.5 text-slate-400">·</span>
                <span className="text-slate-600">{syn.aliases.join(' ، ')}</span>
              </div>
              <button
                type="button"
                aria-label={`حذف مرادف ${syn.canonical}`}
                onClick={() => onRemoveSynonym(syn.id)}
                className="shrink-0 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

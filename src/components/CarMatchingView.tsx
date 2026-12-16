'use client';

import { useState } from 'react';
import { Check, Edit3, XCircle, Plus, Trash2, BookOpen } from 'lucide-react';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';
import { suggestCarMatches } from '@/core/matching';

interface CarMatchingViewProps {
  state: CloudWorkspaceSnapshot;
  onConfirmCar: (
    maqamCarId: string,
    rgCarId: string,
    confidenceScore: number,
    matchReason: string
  ) => void;
  onCancelCar: (maqamCarId: string) => void;
  onUpdateAliases: (side: 'maqam' | 'rg', carId: string, aliases: string[]) => void;
  onAddSynonym: (canonical: string, aliases: string[]) => void;
  onRemoveSynonym: (id: string) => void;
}

export function CarMatchingView({
  state,
  onConfirmCar,
  onCancelCar,
  onUpdateAliases,
  onAddSynonym,
  onRemoveSynonym,
}: CarMatchingViewProps) {
  const [selectedRgByCar, setSelectedRgByCar] = useState<Record<string, string>>({});
  const [editingCarId, setEditingCarId] = useState<string | null>(null);
  const [aliasDraftByCar, setAliasDraftByCar] = useState<Record<string, string>>({});
  const [filterStatus, setFilterStatus] = useState<'all' | 'confirmed' | 'unmatched'>('all');
  const [searchText, setSearchText] = useState('');

  // Synonym dictionary form
  const [synCanonical, setSynCanonical] = useState('');
  const [synAliases, setSynAliases] = useState('');

  const confirmedCount = state.carMappings.filter((c) => c.confirmed).length;
  const unmatchedCount = Math.max(0, state.maqamCars.length - confirmedCount);

  const filteredCars = state.maqamCars.filter((mc) => {
    const existing = state.carMappings.find((m) => m.maqamCarId === mc.id && m.confirmed);
    if (filterStatus === 'confirmed' && !existing) return false;
    if (filterStatus === 'unmatched' && existing) return false;
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      const targetName = existing?.rgCarName?.toLowerCase() ?? '';
      return (
        mc.name.toLowerCase().includes(q) ||
        targetName.includes(q) ||
        (mc.category || '').toLowerCase().includes(q) ||
        (mc.modelYear || '').includes(q)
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
      {/* Main Car Name & Model Matching Screen */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="max-w-xl">
            <h2 className="text-lg font-bold text-slate-900">إدارة أسماء ومطابقة السيارات</h2>
            <p className="mt-1 text-sm text-slate-600">
              يدعم المقارنة بالعربية والإنجليزية مع التحقق من سنة الموديل والفئة والمرادفات. المطابقة تُحفظ داخل الإضافة فقط دون تغيير الأسماء الأصلية في أي نظام، وأي سيارة غير مؤكدة تُستبعد من التحديث تلقائياً.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <input
              type="search"
              aria-label="بحث باسم السيارة أو الموديل"
              placeholder="ابحث باسم السيارة أو السنة..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="w-56 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="تصفية السيارات">
              <button
                type="button"
                onClick={() => setFilterStatus('all')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  filterStatus === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                الكل ({state.maqamCars.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterStatus('confirmed')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  filterStatus === 'confirmed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                مؤكدة ({confirmedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterStatus('unmatched')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  filterStatus === 'unmatched' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                غير مطابقة ({unmatchedCount})
              </button>
            </div>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">اسم السيارة في المقام</th>
                <th className="px-4 py-3">سنة الموديل</th>
                <th className="px-4 py-3">الفئة</th>
                <th className="px-4 py-3">اسم السيارة في Rental Gate (مع الاقتراحات)</th>
                <th className="px-4 py-3">حالة المطابقة</th>
                <th className="px-4 py-3">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCars.map((mc) => {
                const existing = state.carMappings.find((m) => m.maqamCarId === mc.id && m.confirmed);
                const isEditing = !existing || editingCarId === mc.id;
                const suggestions = suggestCarMatches(mc, state.rgCars, state.synonyms);
                const topSuggestion = suggestions[0] ?? null;

                const selectedRgId =
                  selectedRgByCar[mc.id] ?? existing?.rgCarId ?? topSuggestion?.rgCar.id ?? '';
                const matchedSuggestion = suggestions.find((s) => s.rgCar.id === selectedRgId);

                return (
                  <tr key={mc.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 align-top">
                      <div className="font-semibold text-slate-900">{mc.name}</div>
                      <div className="mt-0.5 font-mono text-xs text-slate-500">{mc.id}</div>
                      {/* Multi-alias support per car */}
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label={`أسماء بديلة لـ ${mc.name}`}
                          placeholder="أضف أسماء بديلة مفصولة بفاصلة..."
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

                    <td className="px-4 py-3.5 align-top font-mono tabular-nums text-slate-700">
                      {mc.modelYear || '—'}
                    </td>

                    <td className="px-4 py-3.5 align-top text-slate-700">
                      {mc.category || '—'}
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

                          {topSuggestion && (
                            <div className="text-xs leading-relaxed text-slate-600">
                              <span className="font-semibold text-teal-700">
                                اقتراح ذكي ({topSuggestion.score}%):
                              </span>{' '}
                              {topSuggestion.rgCar.name}
                              <span className="mx-1 text-slate-300">·</span>
                              <span>{topSuggestion.reason}</span>
                              {topSuggestion.yearMatches === false && (
                                <span className="mr-2 font-semibold text-red-700">
                                  (تحذير: سنة الموديل مختلفة!)
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold text-slate-900">{existing?.rgCarName}</div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            <span className="font-mono">{existing?.rgCarId}</span>
                            {' · '}
                            <span>سنة {existing?.rgYear || '—'}</span>
                            {' · '}
                            <span>{existing?.matchReason}</span>
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      {existing ? (
                        <span className="text-xs font-semibold text-emerald-700">مطابقة مؤكدة</span>
                      ) : (
                        <span className="text-xs font-semibold text-amber-700">
                          غير مطابقة (مستبعدة تلقائياً)
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="flex items-center gap-2 whitespace-nowrap">
                        {isEditing ? (
                          <button
                            type="button"
                            disabled={!selectedRgId}
                            onClick={() => {
                              onConfirmCar(
                                mc.id,
                                selectedRgId,
                                matchedSuggestion?.score ?? 100,
                                matchedSuggestion?.reason ?? 'تأكيد يدوي من المستخدم'
                              );
                              setEditingCarId(null);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40 whitespace-nowrap"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            تأكيد المطابقة
                          </button>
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
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              تعديل المطابقة
                            </button>
                            <button
                              type="button"
                              onClick={() => onCancelCar(mc.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              إلغاء المطابقة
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
              يُستخدم القاموس لرفع دقة اقتراحات المطابقة عند اختلاف الإملاء أو اللغة بين النظامين (مثل Camry ⇄ كامري).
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

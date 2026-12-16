'use client';

import { useState } from 'react';
import { Check, Trash2, Edit3 } from 'lucide-react';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';
import { suggestBranchMatch } from '@/core/matching';

interface BranchMatchingViewProps {
  state: CloudWorkspaceSnapshot;
  onConfirmBranch: (maqamBranchId: string, rgBranchId: string) => void;
  onRemoveBranch: (maqamBranchId: string) => void;
}

export function BranchMatchingView({
  state,
  onConfirmBranch,
  onRemoveBranch,
}: BranchMatchingViewProps) {
  const [selectedRgByMaqam, setSelectedRgByMaqam] = useState<Record<string, string>>({});
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'confirmed' | 'unmatched'>('all');

  const confirmedCount = state.branchMappings.filter((b) => b.confirmed).length;
  const unmatchedCount = Math.max(0, state.maqamBranches.length - confirmedCount);

  const filteredBranches = state.maqamBranches.filter((mb) => {
    const existing = state.branchMappings.find((m) => m.maqamBranchId === mb.id && m.confirmed);
    if (filterMode === 'confirmed') return Boolean(existing);
    if (filterMode === 'unmatched') return !existing;
    return true;
  });

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">مطابقة الفروع بين المقام وRental Gate</h2>
            <p className="mt-1 text-sm text-slate-600">
              مفتاح المزامنة الأساسي هو: <strong>معرف الفرع المطابق + معرف السيارة المطابق</strong>. لا يُسمح بتحديث مخزون أي فرع قبل تأكيد مطابقته هنا.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="تصفية الفروع">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                filterMode === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              الكل ({state.maqamBranches.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('confirmed')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                filterMode === 'confirmed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              مؤكدة ({confirmedCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('unmatched')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                filterMode === 'unmatched' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              غير مطابقة ({unmatchedCount})
            </button>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">فرع المقام</th>
                <th className="px-4 py-3">الفرع المقابل في Rental Gate</th>
                <th className="px-4 py-3">حالة المطابقة</th>
                <th className="px-4 py-3">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredBranches.map((mb) => {
                const existing = state.branchMappings.find((m) => m.maqamBranchId === mb.id && m.confirmed);
                const isEditing = !existing || editingBranchId === mb.id;
                const suggestion = suggestBranchMatch(mb.name, state.rgBranches);
                const currentSelection =
                  selectedRgByMaqam[mb.id] ?? existing?.rgBranchId ?? suggestion?.id ?? '';

                return (
                  <tr key={mb.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 align-top">
                      <div className="font-semibold text-slate-900">{mb.name}</div>
                      <div className="mt-0.5 font-mono text-xs text-slate-500">
                        {mb.id} {mb.city ? `· ${mb.city}` : ''}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      {isEditing ? (
                        <div className="space-y-1.5">
                          <select
                            aria-label={`اختر فرع Rental Gate المقابل لـ ${mb.name}`}
                            value={currentSelection}
                            onChange={(e) =>
                              setSelectedRgByMaqam((prev) => ({ ...prev, [mb.id]: e.target.value }))
                            }
                            className="w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                          >
                            <option value="">— اختر فرعاً من Rental Gate —</option>
                            {state.rgBranches.map((rb) => (
                              <option key={rb.id} value={rb.id}>
                                {rb.name} ({rb.id})
                              </option>
                            ))}
                          </select>
                          {suggestion && !existing && (
                            <div className="text-xs text-teal-700">
                              اقتراح تلقائي ({suggestion.score}%): {suggestion.name} — يتطلب تأكيدك اليدوي
                            </div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold text-slate-900">{existing?.rgBranchName}</div>
                          <div className="mt-0.5 font-mono text-xs text-slate-500">{existing?.rgBranchId}</div>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      {existing ? (
                        <span className="text-xs font-semibold text-emerald-700">مطابقة مؤكدة</span>
                      ) : (
                        <span className="text-xs font-semibold text-amber-700">غير مطابق (مستبعد)</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-wrap items-center gap-2">
                        {isEditing ? (
                          <button
                            type="button"
                            disabled={!currentSelection}
                            onClick={() => {
                              onConfirmBranch(mb.id, currentSelection);
                              setEditingBranchId(null);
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
                                setSelectedRgByMaqam((prev) => ({
                                  ...prev,
                                  [mb.id]: existing?.rgBranchId || '',
                                }));
                                setEditingBranchId(mb.id);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              تعديل
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveBranch(mb.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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

      {/* Unmatched Rental Gate Branches Reference */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-bold text-slate-900">فروع Rental Gate المتاحة ({state.rgBranches.length})</h3>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {state.rgBranches.map((rb) => {
            const isLinked = state.branchMappings.some((m) => m.rgBranchId === rb.id && m.confirmed);
            return (
              <div
                key={rb.id}
                className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-800">{rb.name}</div>
                  <div className="font-mono text-slate-500">{rb.id}</div>
                </div>
                <span className={isLinked ? 'font-semibold text-emerald-700' : 'text-slate-500'}>
                  {isLinked ? 'مرتبط' : 'غير مرتبط'}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

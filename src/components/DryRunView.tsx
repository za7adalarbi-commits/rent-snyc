'use client';

import { useState } from 'react';
import { Eye, ShieldCheck, CheckCircle2, Play } from 'lucide-react';
import type { DryRunItem } from '@/core/types';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';
import { STATUS_LABELS_AR } from '@/core/syncEngine';

interface DryRunViewProps {
  state: CloudWorkspaceSnapshot;
  dryRunPlan: DryRunItem[];
  isSyncing: boolean;
  onRunDryRunLog: () => Promise<void>;
  onRunSingleCarTest: (syncKey: string) => Promise<void>;
  onRunFullSync: () => Promise<void>;
}

export function DryRunView({
  state,
  dryRunPlan,
  isSyncing,
  onRunDryRunLog,
  onRunSingleCarTest,
  onRunFullSync,
}: DryRunViewProps) {
  const [confirmItem, setConfirmItem] = useState<DryRunItem | null>(null);

  const updatableItems = dryRunPlan.filter((i) => i.willUpdate);
  const unchangedItems = dryRunPlan.filter((i) => i.status === 'unchanged');
  const excludedItems = dryRunPlan.filter(
    (i) => i.status === 'unmatched_car' || i.status === 'unmatched_branch' || i.status === 'skipped_safety'
  );
  const preservedItems = dryRunPlan.filter((i) => i.status === 'rg_only_preserved');

  return (
    <div className="space-y-6">
      {/* Header & Single-Car Verification Gate */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-lg font-bold text-slate-900">وضع المعاينة — Dry Run</h2>
            <p className="mt-1 text-sm text-slate-600">
              يعرض الأعداد الحالية في Rental Gate مقابل المقام والعدد الدقيق الذي سيتم استبداله (دون إضافة الفرق، ودون حذف أو تصفير سيارات Rental Gate غير الموجودة في المقام). لا يُرسل أي طلب تعديل في وضع المعاينة.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void onRunDryRunLog()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              تسجيل تقرير المعاينة
            </button>
            <button
              type="button"
              disabled={isSyncing || !state.settings.singleCarTestPassed || updatableItems.length === 0}
              onClick={() => void onRunFullSync()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              تنفيذ المزامنة الكاملة ({updatableItems.length})
            </button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
          <span>
            مؤهلة للتحديث: <strong className="font-mono tabular-nums text-emerald-700">{updatableItems.length}</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            متساوية بدون تغيير: <strong className="font-mono tabular-nums text-slate-900">{unchangedItems.length}</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            مستبعدة (غير مطابقة/حماية): <strong className="font-mono tabular-nums text-amber-700">{excludedItems.length}</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            محمية في Rental Gate فقط: <strong className="font-mono tabular-nums text-slate-900">{preservedItems.length}</strong>
          </span>
        </div>

        {/* Single-Car Approval Status */}
        <div
          className={`mt-4 flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between ${
            state.settings.singleCarTestPassed
              ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
              : 'border-amber-200 bg-amber-50/60 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2.5 text-sm">
            {state.settings.singleCarTestPassed ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : (
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            )}
            <div>
              <div className="font-bold">
                {state.settings.singleCarTestPassed
                  ? 'تم اجتياز اختبار تحديث السيارة الواحدة والتحقق بإعادة القراءة'
                  : 'الخطوة الإلزامية قبل التحديث الجماعي: اختبار تحديث سيارة واحدة بموافقتك'}
              </div>
              <div className="mt-0.5 text-xs opacity-90">
                {state.settings.singleCarTestPassed
                  ? state.settings.singleCarTestDetail || 'يمكنك الآن تنفيذ المزامنة الكاملة أو تشغيل المزامنة التلقائية بأمان.'
                  : 'اضغط على «اختبار تحديث هذه السيارة» بجانب أي سيارة مؤهلة في الجدول أدناه للموافقة عليها والتحقق من نجاح إعادة قراءة العدد الجديد.'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Dry Run Detailed Comparison Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">الفرع</th>
                <th className="px-4 py-3">السيارة (المقام ⇄ Rental Gate)</th>
                <th className="px-4 py-3">الحالي في Rental Gate</th>
                <th className="px-4 py-3">المتاح في المقام</th>
                <th className="px-4 py-3">العدد بعد المزامنة</th>
                <th className="px-4 py-3">الفرق</th>
                <th className="px-4 py-3">الحالة والسبب</th>
                <th className="px-4 py-3">اختبار سيارة واحدة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dryRunPlan.map((item) => (
                <tr key={item.syncKey} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-medium text-slate-900">
                      {item.rgBranchName || item.maqamBranchName}
                    </div>
                    {item.rgBranchName && item.rgBranchName !== item.maqamBranchName && (
                      <div className="text-xs text-slate-500">المقام: {item.maqamBranchName}</div>
                    )}
                  </td>

                  <td className="px-4 py-3.5 align-top">
                    <div className="font-semibold text-slate-900">{item.maqamCarName}</div>
                    <div className="text-xs text-slate-500">
                      Rental Gate: {item.rgCarName || 'غير مطابقة'}
                    </div>
                  </td>

                  <td className="px-4 py-3.5 align-top font-mono font-semibold tabular-nums text-slate-700">
                    {item.currentRgCount ?? '—'}
                  </td>

                  <td className="px-4 py-3.5 align-top font-mono font-semibold tabular-nums text-slate-900">
                    {item.status === 'rg_only_preserved' ? '—' : item.maqamCount}
                  </td>

                  <td className="px-4 py-3.5 align-top font-mono font-bold tabular-nums text-teal-800">
                    {item.targetCount ?? '—'}
                  </td>

                  <td className="px-4 py-3.5 align-top font-mono font-semibold tabular-nums">
                    {item.diff === null ? (
                      '—'
                    ) : (
                      <span
                        dir="ltr"
                        className={
                          item.diff > 0
                            ? 'text-emerald-700'
                            : item.diff < 0
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }
                      >
                        {item.diff > 0 ? `+${item.diff}` : item.diff}
                      </span>
                    )}
                  </td>

                  <td className="px-4 py-3.5 align-top">
                    <div
                      className={`text-xs font-semibold ${
                        item.status === 'updated'
                          ? 'text-emerald-700'
                          : item.status === 'unchanged' || item.status === 'rg_only_preserved'
                            ? 'text-slate-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {item.status === 'updated' ? 'جاهز للاستبدال' : STATUS_LABELS_AR[item.status]}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">{item.reason}</div>
                  </td>

                  <td className="px-4 py-3.5 align-top">
                    {item.willUpdate ? (
                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={() => setConfirmItem(item)}
                        className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        اختبار تحديث هذه السيارة
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">لا يتطلب تعديلاً</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Explicit User Approval Dialog for First Real Single-Car Update */}
      {confirmItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="single-car-modal-title"
        >
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <h3 id="single-car-modal-title" className="text-lg font-bold text-slate-900">
              تأكيد تحديث سيارة واحدة والتحقق بإعادة القراءة
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              سيتم استبدال العدد الحالي في Rental Gate بالعدد المتاح في المقام لهذه السيارة فقط، ثم إعادة قراءة المخزون تلقائياً للتأكد من نجاح التحديث.
            </p>

            <div className="mt-4 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">الفرع:</span>
                <strong className="text-slate-900">{confirmItem.rgBranchName}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">السيارة في المقام:</span>
                <strong className="text-slate-900">{confirmItem.maqamCarName}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">السيارة في Rental Gate:</span>
                <strong className="text-slate-900">{confirmItem.rgCarName}</strong>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="text-slate-500">العدد الحالي ← العدد الجديد:</span>
                <strong className="font-mono tabular-nums text-teal-800">
                  {confirmItem.currentRgCount} ← {confirmItem.targetCount}
                </strong>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmItem(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={async () => {
                  const key = confirmItem.syncKey;
                  setConfirmItem(null);
                  await onRunSingleCarTest(key);
                }}
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
              >
                أوافق — تنفيذ التحديث والتحقق الآن
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

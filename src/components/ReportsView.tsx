'use client';

import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, RotateCcw } from 'lucide-react';
import type { SyncRowStatus } from '@/core/types';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';
import { STATUS_LABELS_AR } from '@/core/syncEngine';
import { buildReportCsv, buildReportXlsx } from '@/core/zipAndExcel';
import { formatArDateTime } from '@/core/format';

interface ReportsViewProps {
  state: CloudWorkspaceSnapshot;
  onRollbackChange?: (target: { changeId?: string; runId?: string }) => Promise<void>;
}

export function ReportsView({ state, onRollbackChange }: ReportsViewProps) {
  const [searchCar, setSearchCar] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SyncRowStatus>('all');
  const [selectedRunId, setSelectedRunId] = useState<string>('all');
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);

  const allRows = useMemo(() => {
    const runs =
      selectedRunId === 'all'
        ? state.syncHistory
        : state.syncHistory.filter((r) => r.runId === selectedRunId);
    return runs.flatMap((r) => r.rows);
  }, [state.syncHistory, selectedRunId]);

  const uniqueBranches = useMemo(() => {
    const set = new Set<string>();
    for (const r of allRows) {
      if (r.branchName) set.add(r.branchName);
    }
    return Array.from(set);
  }, [allRows]);

  const filteredRows = useMemo(() => {
    return allRows.filter((row) => {
      if (branchFilter !== 'all' && row.branchName !== branchFilter) return false;
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (searchCar.trim()) {
        const q = searchCar.trim().toLowerCase();
        return (
          row.maqamCarName.toLowerCase().includes(q) ||
          row.rgCarName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allRows, branchFilter, statusFilter, searchCar]);

  const handleExportCsv = () => {
    const csv = buildReportCsv(filteredRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `maqam-rentalgate-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = () => {
    const xlsxBytes = buildReportXlsx(filteredRows);
    const buffer = new ArrayBuffer(xlsxBytes.byteLength);
    new Uint8Array(buffer).set(xlsxBytes);
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `maqam-rentalgate-report-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRollback = async (changeId: string) => {
    if (!onRollbackChange) return;
    setRollingBackId(changeId);
    try {
      await onRollbackChange({ changeId });
    } finally {
      setRollingBackId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Phase 8 Audit Trail (old_value -> new_value) + Rollback / Restore */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              سجل تعديلات المخزون والاستعادة الآمنة (Audit &amp; Rollback)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              يسجل كل تعديل مع القيمة القديمة (old_value) والقيمة الجديدة (new_value) مع إمكانية الاستعادة الفورية (Rollback) دون المساس بأي حجوزات أو عملاء.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-600">
            {state.auditChanges.length} سجل تعديل محفوظ
          </span>
        </div>

        {state.auditChanges.length === 0 ? (
          <div className="mt-4 rounded-lg border border-slate-100 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
            لا توجد تعديلات مخزون مسجلة للاستعادة بعد. عند تنفيذ اختبار سيارة واحدة أو مزامنة معتمدة سيظهر سجل القيمة القديمة والجديدة وزر الاستعادة هنا.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-2.5">الوقت</th>
                  <th className="px-4 py-2.5">الفرع</th>
                  <th className="px-4 py-2.5">السيارة</th>
                  <th className="px-4 py-2.5">القيمة القديمة (old_value)</th>
                  <th className="px-4 py-2.5">القيمة الجديدة (new_value)</th>
                  <th className="px-4 py-2.5">حالة الاستعادة</th>
                  <th className="px-4 py-2.5">استعادة (Rollback)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.auditChanges.map((ch) => (
                  <tr key={ch.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      <div>{formatArDateTime(ch.recordedAt)}</div>
                      {ch.operationId && (
                        <div className="mt-0.5 text-[10px] text-slate-400" dir="ltr">
                          {ch.operationId}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-900">{ch.branchName}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{ch.carName}</td>
                    <td className="px-4 py-3 font-mono font-bold tabular-nums text-slate-700">
                      {ch.oldValue}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold tabular-nums text-teal-700">
                      {ch.newValue}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {ch.rolledBack ? (
                        <div>
                          <span className="font-semibold text-amber-700">
                            تمت الاستعادة ({formatArDateTime(ch.rolledBackAt)})
                          </span>
                          {ch.externalRollbackNote && (
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {ch.externalRollbackNote}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <span className="font-semibold text-emerald-700">مطبّق</span>
                          {ch.externalRollbackNote && (
                            <div className="mt-0.5 text-[11px] text-red-700">
                              {ch.externalRollbackNote}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={ch.rolledBack || rollingBackId === ch.id || !onRollbackChange}
                        onClick={() => void handleRollback(ch.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40 whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        {ch.rolledBack ? 'مُستعاد' : `استعادة إلى ${ch.oldValue}`}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Filter & Export Bar */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">التقارير والسجل التاريخي للمزامنة</h2>
            <p className="mt-1 text-sm text-slate-600">
              يعرض كل عملية مزامنة بالتفصيل (مع منع ظهور أي توكنات في التقارير أو ملفات التصدير).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              تصدير CSV
            </button>
            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-45 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              تصدير Excel (.xlsx)
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            type="search"
            aria-label="البحث باسم السيارة في التقارير"
            placeholder="البحث باسم السيارة..."
            value={searchCar}
            onChange={(e) => setSearchCar(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />

          <select
            aria-label="تصفية حسب الفرع"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">جميع الفروع</option>
            {uniqueBranches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            aria-label="تصفية حسب حالة العملية"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SyncRowStatus)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">جميع الحالات</option>
            {(Object.keys(STATUS_LABELS_AR) as SyncRowStatus[]).map((st) => (
              <option key={st} value={st}>
                {STATUS_LABELS_AR[st]}
              </option>
            ))}
          </select>

          <select
            aria-label="اختيار دورة مزامنة"
            value={selectedRunId}
            onChange={(e) => setSelectedRunId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">كل عمليات المزامنة ({state.syncHistory.length})</option>
            {state.syncHistory.map((run) => (
              <option key={run.runId} value={run.runId}>
                {formatArDateTime(run.finishedAt)} ·{' '}
                {run.isDryRun ? 'معاينة' : run.isSingleCarTest ? 'اختبار سيارة واحدة' : 'مزامنة فعلية'}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Detailed Report Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        {filteredRows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="text-base font-semibold text-slate-800">لا توجد سجلات تقارير مطابقة حالياً</div>
            <p className="mt-1 text-sm text-slate-500">
              نفّذ معاينة (Sync Preview) أو اختبار سيارة واحدة أو مزامنة الآن لتظهر التقارير التفصيلية هنا مع إمكانية التصدير إلى Excel وCSV.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">التاريخ والوقت</th>
                  <th className="px-4 py-3">الفرع</th>
                  <th className="px-4 py-3">السيارة في المقام</th>
                  <th className="px-4 py-3">السيارة في Rental Gate</th>
                  <th className="px-4 py-3">السابق (RG)</th>
                  <th className="px-4 py-3">الجديد (المقام)</th>
                  <th className="px-4 py-3">الفرق</th>
                  <th className="px-4 py-3">الحالة</th>
                  <th className="px-4 py-3">سبب الفشل / التحقق</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {formatArDateTime(row.timestamp)}
                    </td>
                    <td className="px-4 py-3 text-slate-900">{row.branchName}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{row.maqamCarName}</td>
                    <td className="px-4 py-3 text-slate-700">{row.rgCarName}</td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                      {row.previousRgCount ?? '—'}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums text-slate-900">
                      {row.newMaqamCount ?? '—'}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {row.diff === null ? '—' : <span dir="ltr">{row.diff > 0 ? `+${row.diff}` : row.diff}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-semibold ${
                          row.status === 'updated'
                            ? 'text-emerald-700'
                            : row.status === 'connection_error' || row.status === 'auth_error'
                              ? 'text-red-700'
                              : row.status === 'unchanged' || row.status === 'rg_only_preserved'
                                ? 'text-slate-600'
                                : 'text-amber-700'
                        }`}
                      >
                        {STATUS_LABELS_AR[row.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {row.verifiedByReadBack
                        ? 'تم التحقق بإعادة القراءة'
                        : row.failureReason || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

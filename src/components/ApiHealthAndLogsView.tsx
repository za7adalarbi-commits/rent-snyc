'use client';

import { useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Clock,
  Pause,
  Play,
  RefreshCw,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import type {
  ApiHealthSnapshot,
  PlatformAuthStatusSnapshot,
  PlatformId,
  StructuredErrorLog,
  SyncCheckpoint,
} from '@/core/types';
import { formatArDateTime } from '@/core/format';

interface ApiHealthViewProps {
  authStatus: Record<PlatformId, PlatformAuthStatusSnapshot>;
  checkpoint: SyncCheckpoint;
  healthHistory: ApiHealthSnapshot[];
  isRunningCron: boolean;
  onRunManualBackendSync: () => Promise<void>;
  onTogglePause: (paused: boolean) => Promise<void>;
}

export function ApiHealthView({
  authStatus,
  checkpoint,
  healthHistory,
  isRunningCron,
  onRunManualBackendSync,
  onTogglePause,
}: ApiHealthViewProps) {
  return (
    <div className="space-y-6">
      {/* Phase 7 Backend Scheduled Job (15-min Cron) Control Panel */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-700">
              <Clock className="h-4 w-4" />
              المزامنة الخلفية المجدولة (Backend Cron · تعمل حتى عند إغلاق المتصفح)
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              {checkpoint.paused
                ? 'الجدولة التلقائية متوقفة مؤقتاً (Paused)'
                : `الجدولة الخلفية مفعّلة كل ${checkpoint.intervalMinutes} دقيقة (${checkpoint.cronSchedule})`}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              مربوطة بمسار <span className="font-mono" dir="ltr">/api/cron/sync</span> في{' '}
              <span className="font-mono" dir="ltr">vercel.json</span> مع قفل تشغيل أحادي (Single-Flight Lock)، إعادة محاولة محدودة، ونقطة استئناف (Checkpoint).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void onTogglePause(!checkpoint.paused)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              {checkpoint.paused ? (
                <>
                  <Play className="h-4 w-4 text-emerald-700" />
                  استئناف الجدولة (15 د)
                </>
              ) : (
                <>
                  <Pause className="h-4 w-4 text-amber-700" />
                  إيقاف مؤقت للجدولة
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isRunningCron}
              onClick={() => void onRunManualBackendSync()}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${isRunningCron ? 'animate-spin' : ''}`} />
              {isRunningCron ? 'جارٍ الفحص والسحب...' : 'تشغيل فحص ومزامنة يدوية الآن'}
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-xs sm:grid-cols-4">
          <div>
            <div className="text-slate-500">آخر تشغيل</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
              {formatArDateTime(checkpoint.lastRunAt)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">آخر نجاح كامل (Incremental)</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-emerald-700">
              {formatArDateTime(checkpoint.lastSuccessfulSyncAt)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">نقطة الاستئناف (Cursor)</div>
            <div className="mt-1 font-mono text-slate-800" dir="ltr">
              {checkpoint.lastCheckpointCursor || '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">حالة القفل (Lock)</div>
            <div className="mt-1 font-semibold text-slate-900">
              {checkpoint.inProgress ? `قيد التنفيذ (${checkpoint.lockOwner})` : 'متاح (غير مقفل)'}
            </div>
          </div>
        </div>
      </section>

      {/* Per-Platform Live Status Cards */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {(['maqam', 'rentalgate'] as PlatformId[]).map((svc) => {
          const st = authStatus[svc];
          return (
            <div key={svc} className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-teal-700" />
                  <h3 className="text-sm font-bold text-slate-900">{st.label}</h3>
                </div>
                <span
                  className={`text-xs font-bold ${
                    st.lastAuthStatus === 'connected' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {st.lastHttpStatus ? `HTTP ${st.lastHttpStatus}` : 'لم يُفحص بعد'}
                </span>
              </div>
              <div className="mt-2 font-mono text-xs text-slate-500" dir="ltr">
                {st.baseUrl}
              </div>
              <div className="mt-3 text-xs text-slate-700">
                {st.lastError || (st.lastAuthStatus === 'connected' ? 'واجهة API تستجيب بنجاح وتعيد بيانات صالحة.' : 'بانتظار اختبار الاتصال الفعلي مع بيانات الاعتماد.')}
              </div>
            </div>
          );
        })}
      </section>

      {/* Health Probe History Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">
            سجل فحوصات صحة واجهات API ({healthHistory.length})
          </h3>
        </div>
        {healthHistory.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500">
            لم تُسجل فحوصات حية في هذه الجلسة بعد. اضغط «تشغيل فحص ومزامنة يدوية الآن» أو اختبر أي منصة من «إعدادات المصادقة».
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">الوقت</th>
                  <th className="px-4 py-3">المنصة</th>
                  <th className="px-4 py-3">الحالة</th>
                  <th className="px-4 py-3">زمن الاستجابة</th>
                  <th className="px-4 py-3">الصفحات / السجلات</th>
                  <th className="px-4 py-3">النتيجة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {healthHistory.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {formatArDateTime(h.checkedAt)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {h.service === 'maqam' ? 'المقام' : 'Rental Gate'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      <span className={`inline-flex items-center gap-1 font-bold ${h.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                        {h.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                        {h.httpStatus ? `HTTP ${h.httpStatus}` : 'Network'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600">
                      {h.latencyMs}ms
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700">
                      {h.pagesFetched} ص · {h.itemsFetched} سجل
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{h.summary}</td>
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

export function ErrorLogsView({ errorLogs }: { errorLogs: StructuredErrorLog[] }) {
  const [serviceFilter, setServiceFilter] = useState<'all' | 'maqam' | 'rentalgate' | 'system'>('all');

  const filtered = errorLogs.filter(
    (e) => serviceFilter === 'all' || e.service === serviceFilter
  );

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                سجل الأخطاء المهيكلة والمنقّحة (Error Logs)
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                يسجل اسم الخدمة، المسار، طريقة HTTP، ورمز الاستجابة مع سبب الخطأ وخطوة الحل — بدون تسجيل أي Tokens أو Cookies أبداً.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {[
              { id: 'all', label: `الكل (${errorLogs.length})` },
              { id: 'maqam', label: 'المقام' },
              { id: 'rentalgate', label: 'Rental Gate' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setServiceFilter(tab.id as typeof serviceFilter)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  serviceFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            لا توجد أخطاء مسجلة في هذا التصنيف حالياً.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((err) => (
              <div key={err.id} className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-red-700">
                      {err.service === 'maqam'
                        ? 'نظام المقام'
                        : err.service === 'rentalgate'
                          ? 'Rental Gate'
                          : 'النظام'}
                    </span>
                    <span className="font-mono text-slate-600" dir="ltr">
                      {err.method} {err.endpoint}
                    </span>
                    {err.httpStatus && (
                      <span className="font-mono font-bold text-red-700">
                        HTTP {err.httpStatus}
                      </span>
                    )}
                    <span className="font-mono text-slate-500">({err.category})</span>
                  </div>
                  <span className="font-mono tabular-nums text-slate-400">
                    {formatArDateTime(err.timestamp)}
                  </span>
                </div>
                <div className="mt-2 text-sm text-slate-900">{err.message}</div>
                {err.resolutionHint && (
                  <div className="mt-2 rounded bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <strong>توجيه الحل:</strong> {err.resolutionHint}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

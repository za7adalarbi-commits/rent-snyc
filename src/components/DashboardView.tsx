'use client';

import { RefreshCw, ArrowLeft, AlertTriangle, Clock, KeyRound } from 'lucide-react';
import type { DryRunItem } from '@/core/types';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';
import { evaluateCarMappings } from '@/core/matching';
import { formatArDateTime } from '@/core/format';
import type { NavTab } from './Sidebar';

interface DashboardViewProps {
  workspace: CloudWorkspaceSnapshot;
  dryRunPlan: DryRunItem[];
  isRefreshing: boolean;
  onRefreshWorkspace: () => Promise<void>;
  onNavigate: (tab: NavTab) => void;
}

export function DashboardView({
  workspace,
  dryRunPlan,
  isRefreshing,
  onRefreshWorkspace,
  onNavigate,
}: DashboardViewProps) {
  const evaluatedCars = evaluateCarMappings(
    workspace.maqamCars,
    workspace.rgCars,
    workspace.carMappings,
    workspace.synonyms
  );

  const matchedCars = evaluatedCars.filter((r) => r.status === 'Matched').length;
  const needsReviewOrConflict = evaluatedCars.filter(
    (r) => r.status === 'Needs Review' || r.status === 'Conflict' || r.status === 'Possible Match'
  ).length;
  const matchedBranches = workspace.branchMappings.filter((b) => b.confirmed).length;
  const stockDifferences = dryRunPlan.filter((i) => i.diff !== null && i.diff !== 0).length;
  const errorsCount = workspace.errorLogs.length;

  const maqamAuth = workspace.authStatus.maqam;
  const rgAuth = workspace.authStatus.rentalgate;
  const anyAuthAlert = maqamAuth.tokenExpiredAlert || rgAuth.tokenExpiredAlert;

  return (
    <div className="space-y-6">
      {/* Auth Expiry / Malformed Token Alert Strip */}
      {anyAuthAlert && (
        <section className="flex flex-col justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-5 py-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5 text-sm text-red-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <div>
              <strong>تنبيه مصادقة فوري:</strong> إحدى المنصتين رفضت الطلب (401/403 أو Access Denied). حدّث بيانات الاعتماد من الخادم قبل تشغيل السحب الحي.
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('auth-settings')}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
          >
            <KeyRound className="h-3.5 w-3.5" />
            إعدادات المصادقة
          </button>
        </section>
      )}

      {/* Primary Integration & 15-min Backend Cron Overview */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-700">
              <Clock className="h-3.5 w-3.5" />
              Al Maqam (Source) ↔ Rental Gate (Target) · جدولة خلفية كل {workspace.syncCheckpoint.intervalMinutes} دقيقة ({workspace.syncCheckpoint.cronSchedule})
            </div>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              {workspace.syncCheckpoint.paused
                ? 'المزامنة الخلفية المجدولة متوقفة مؤقتاً'
                : 'نظام التكامل والجدولة الخلفية جاهز (يعمل حتى عند إغلاق المتصفح)'}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span>
                آخر تشغيل:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatArDateTime(workspace.syncCheckpoint.lastRunAt)}
                </strong>
              </span>
              <span>
                آخر نجاح:{' '}
                <strong className="font-mono tabular-nums text-emerald-700">
                  {formatArDateTime(workspace.syncCheckpoint.lastSuccessfulSyncAt)}
                </strong>
              </span>
              <span>
                مصدر الكتالوج:{' '}
                <strong className="text-slate-900">
                  {workspace.maqamCars.some((c) => c.dataSource === 'live_api')
                    ? 'بيانات API حية'
                    : 'بيانات معاينة محلية (preview_seed)'}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void onRefreshWorkspace()}
              disabled={isRefreshing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              تحديث
            </button>
            <button
              type="button"
              onClick={() => onNavigate('inventory-comparison')}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            >
              مقارنة المخزون ({stockDifferences} فرق)
              <ArrowLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('auth-settings')}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <KeyRound className="h-4 w-4" />
              مدير المصادقة
            </button>
          </div>
        </div>

        {!workspace.settings.singleCarTestPassed && (
          <div className="mt-5 flex flex-col justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 sm:flex-row sm:items-center">
            <div className="text-sm text-amber-900">
              <strong>بوابة الأمان الإلزامية مفعّلة:</strong> لن يتم تعديل أي مخزون خارجي على Rental Gate قبل مراجعة «معاينة التغييرات» وتنفيذ اختبار معتمد لسيارة واحدة.
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sync-preview')}
              className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-amber-900 underline underline-offset-4 hover:text-amber-700 whitespace-nowrap"
            >
              فتح معاينة التغييرات
              <ArrowLeft className="h-4 w-4" />
            </button>
          </div>
        )}
      </section>

      {/* Independent Platform Auth & Health Cards */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs text-slate-500">SOURCE PLATFORM — نظام المقام</div>
              <div className="mt-1 text-base font-bold text-slate-900">
                {maqamAuth.lastAuthStatus === 'connected'
                  ? 'مصادقة حية مؤكدة'
                  : maqamAuth.configured
                    ? `مُهيأ (${maqamAuth.credentialSource})`
                    : 'غير مُهيأ بعد على الخادم'}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500" dir="ltr">
                {workspace.settings.maqamBaseUrl}
                {workspace.settings.maqamEndpointPath}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('maqam-branches')}
              className="shrink-0 text-xs font-semibold text-teal-700 hover:text-teal-900"
            >
              فروع وسيارات المقام
            </button>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
            <span>
              الفروع: <strong className="font-mono text-slate-900">{workspace.maqamBranches.length}</strong> · السيارات:{' '}
              <strong className="font-mono text-slate-900">{workspace.maqamCars.length}</strong>
            </span>
            <span className="font-mono text-slate-500">
              {maqamAuth.lastHttpStatus ? `HTTP ${maqamAuth.lastHttpStatus}` : 'لم يُفحص'}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs text-slate-500">TARGET PLATFORM — نظام Rental Gate</div>
              <div className="mt-1 text-base font-bold text-slate-900">
                {rgAuth.lastAuthStatus === 'connected'
                  ? 'مصادقة حية مؤكدة'
                  : rgAuth.configured
                    ? `مُهيأ (${rgAuth.credentialSource})`
                    : 'غير مُهيأ بعد على الخادم'}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500" dir="ltr">
                {workspace.settings.rgBaseUrl}
                {workspace.settings.rgReadPath}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rg-branches')}
              className="shrink-0 text-xs font-semibold text-teal-700 hover:text-teal-900"
            >
              فروع وسيارات RG
            </button>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
            <span>
              الفروع: <strong className="font-mono text-slate-900">{workspace.rgBranches.length}</strong> · السيارات:{' '}
              <strong className="font-mono text-slate-900">{workspace.rgCars.length}</strong>
            </span>
            <span className="font-mono text-slate-500">
              {rgAuth.lastHttpStatus ? `HTTP ${rgAuth.lastHttpStatus}` : 'لم يُفحص'}
            </span>
          </div>
        </div>
      </section>

      {/* Complete Phase 9 KPI Grid: Branches, Cars, Matches, Differences, Errors */}
      <section aria-label="إحصائيات التكامل والمخزون">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          <KpiCell
            label="فروع المقام / Rental Gate"
            value={`${workspace.maqamBranches.length} / ${workspace.rgBranches.length}`}
            sub={`${matchedBranches} فرع مطابق ومؤكد`}
          />
          <KpiCell
            label="سيارات المقام / Rental Gate"
            value={`${workspace.maqamCars.length} / ${workspace.rgCars.length}`}
            sub="منفصلة ومخزنة حسب المصدر"
          />
          <KpiCell
            label="مطابقات سيارات مؤكدة (Matched)"
            value={String(matchedCars)}
            tone="success"
            sub={`من أصل ${workspace.maqamCars.length} سيارة في المقام`}
          />
          <KpiCell
            label="تحتاج مراجعة أو تعارض"
            value={String(needsReviewOrConflict)}
            tone={needsReviewOrConflict > 0 ? 'warning' : 'neutral'}
            sub="موقوفة عن التحديث حتى الاعتماد"
          />
          <KpiCell
            label="فروقات المخزون (Differences)"
            value={String(stockDifferences)}
            tone={stockDifferences > 0 ? 'warning' : 'success'}
            sub="سجلات يختلف فيها العدد بين المنصتين"
          />
          <KpiCell
            label="تعديلات قابلة للاستعادة (Rollback)"
            value={String(workspace.auditChanges.filter((c) => !c.rolledBack).length)}
            sub={`إجمالي سجلات التدقيق: ${workspace.auditChanges.length}`}
          />
          <KpiCell
            label="أخطاء واجهات API المسجلة"
            value={String(errorsCount)}
            tone={errorsCount > 0 ? 'danger' : 'neutral'}
            sub="منقّحة بالكامل من أي توكنات"
          />
          <KpiCell
            label="سيارات Rental Gate المحمية"
            value={String(dryRunPlan.filter((i) => i.status === 'rg_only_preserved').length)}
            sub="لا تُحذف ولا تُصفّر أبداً"
          />
        </div>
      </section>

      {/* Recent Operations Log */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">سجل العمليات الأخير</h3>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <button
              type="button"
              onClick={() => onNavigate('error-logs')}
              className="text-red-700 hover:text-red-900"
            >
              سجل الأخطاء ({errorsCount})
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sync-history')}
              className="text-teal-700 hover:text-teal-900"
            >
              سجل المزامنات والاستعادة
            </button>
          </div>
        </div>
        <div className="divide-y divide-slate-100">
          {workspace.logs.slice(0, 8).map((log) => (
            <div
              key={log.id}
              className="flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`text-xs font-semibold ${
                    log.level === 'error'
                      ? 'text-red-700'
                      : log.level === 'warning'
                        ? 'text-amber-700'
                        : log.level === 'success'
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                  }`}
                >
                  {log.level === 'error'
                    ? 'خطأ'
                    : log.level === 'warning'
                      ? 'تنبيه'
                      : log.level === 'success'
                        ? 'نجاح'
                        : 'معلومة'}
                </span>
                <span className="text-slate-800">{log.message}</span>
              </div>
              <span className="shrink-0 font-mono text-xs tabular-nums text-slate-400">
                {formatArDateTime(log.timestamp)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function KpiCell({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}) {
  const valueClass =
    tone === 'success'
      ? 'text-emerald-700'
      : tone === 'warning'
        ? 'text-amber-700'
        : tone === 'danger'
          ? 'text-red-700'
          : 'text-slate-900';

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-2 font-mono text-2xl font-bold tabular-nums ${valueClass}`}>
        {value}
      </div>
      <div className="mt-1 text-xs text-slate-500">{sub}</div>
    </div>
  );
}

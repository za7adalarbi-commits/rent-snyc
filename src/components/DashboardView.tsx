'use client';

import { RefreshCw, ArrowLeft, Monitor, Download } from 'lucide-react';
import type { DryRunItem } from '@/core/types';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';
import { formatArDateTime } from '@/core/format';
import type { NavTab } from './Sidebar';

interface DashboardViewProps {
  workspace: CloudWorkspaceSnapshot;
  dryRunPlan: DryRunItem[];
  isRefreshing: boolean;
  onRefreshWorkspace: () => Promise<void>;
  onNavigate: (tab: NavTab) => void;
}

const CONN_LABELS: Record<string, { label: string; color: string }> = {
  unconfigured: { label: 'غير مُعد بعد محلياً', color: 'text-slate-600' },
  testing: { label: 'جارٍ الفحص...', color: 'text-amber-700' },
  connected: { label: 'متصل بنجاح (عبر Chrome)', color: 'text-emerald-700' },
  expired: { label: 'انتهت صلاحية التوكن', color: 'text-red-700' },
  error: { label: 'خطأ في الاتصال', color: 'text-red-700' },
};

export function DashboardView({
  workspace,
  dryRunPlan,
  isRefreshing,
  onRefreshWorkspace,
  onNavigate,
}: DashboardViewProps) {
  const activeDevices = workspace.devices.filter((d) => !d.revoked);
  const autoSyncDevices = activeDevices.filter((d) => d.autoSyncEnabled);
  const primaryDevice = activeDevices[0] ?? null;

  const lastRun = workspace.syncHistory[0] ?? null;
  const lastSyncAt = lastRun?.finishedAt ?? primaryDevice?.lastSyncAt ?? null;
  const nextSyncAt = autoSyncDevices[0]?.nextSyncAt ?? null;

  const matchedCars = workspace.carMappings.filter((c) => c.confirmed).length;
  const matchedBranches = workspace.branchMappings.filter((b) => b.confirmed).length;
  const unmatchedCars = Math.max(0, workspace.maqamCars.length - matchedCars);
  const unmatchedBranches = Math.max(0, workspace.maqamBranches.length - matchedBranches);

  const updatedCount = lastRun
    ? lastRun.updatedCount
    : dryRunPlan.filter((i) => i.willUpdate).length;
  const unchangedCount = lastRun
    ? lastRun.unchangedCount
    : dryRunPlan.filter((i) => i.status === 'unchanged').length;
  const errorCount = lastRun ? lastRun.errorCount : 0;

  // Aggregate system connection states reported by active Chrome devices
  const maqamState = activeDevices.some((d) => d.maqamStatus === 'connected')
    ? 'connected'
    : activeDevices.some((d) => d.maqamStatus === 'expired')
      ? 'expired'
      : activeDevices.some((d) => d.maqamStatus === 'error')
        ? 'error'
        : 'unconfigured';

  const rgState = activeDevices.some((d) => d.rgStatus === 'connected')
    ? 'connected'
    : activeDevices.some((d) => d.rgStatus === 'expired')
      ? 'expired'
      : activeDevices.some((d) => d.rgStatus === 'error')
        ? 'error'
        : 'unconfigured';

  const maqamMeta = CONN_LABELS[maqamState] ?? CONN_LABELS.unconfigured;
  const rgMeta = CONN_LABELS[rgState] ?? CONN_LABELS.unconfigured;

  return (
    <div className="space-y-6">
      {/* Primary Cloud Sync & Chrome Alarms Overview Strip */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">
              المزامنة التلقائية عبر إضافة Chrome (Chrome Alarms · كل {workspace.settings.autoSyncIntervalMinutes} دقيقة · بدون Vercel Cron)
            </div>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              {autoSyncDevices.length > 0
                ? `المزامنة التلقائية مفعّلة على ${autoSyncDevices.length} جهاز (أثناء تشغيل Chrome)`
                : 'لا يوجد جهاز متصل بالمزامنة التلقائية حالياً'}
            </h2>
            <div className="mt-2 flex flex-col gap-1 text-sm text-slate-600 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
              <span>
                آخر مزامنة مسجلة:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatArDateTime(lastSyncAt)}
                </strong>
              </span>
              <span aria-hidden="true" className="hidden text-slate-300 sm:inline">
                ·
              </span>
              <span>
                الموعد المتوقع التالي:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {nextSyncAt ? formatArDateTime(nextSyncAt) : 'يُجدول عند فتح Chrome'}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex w-full shrink-0 flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => void onRefreshWorkspace()}
              disabled={isRefreshing}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap sm:w-auto"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              تحديث الحالة السحابية
            </button>
            <button
              type="button"
              onClick={() => onNavigate('devices')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap sm:w-auto"
            >
              <Monitor className="h-4 w-4" aria-hidden="true" />
              إدارة أجهزة Chrome ({activeDevices.length})
            </button>
            <a
              href="/api/extension/download-zip"
              download="maqam-rentalgate-sync-extension.zip"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap sm:w-auto"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              تحميل الإضافة ZIP
            </a>
          </div>
        </div>

        {!workspace.settings.singleCarTestPassed && (
          <div className="mt-5 flex flex-col justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 sm:flex-row sm:items-center">
            <div className="text-sm text-amber-900">
              <strong>بوابة الحماية مفعّلة:</strong> راجع وضع المعاينة (Dry Run) وأتمّ اختبار تحديث سيارة واحدة بموافقتك وإعادة القراءة قبل التحديث الجماعي.
            </div>
            <button
              type="button"
              onClick={() => onNavigate('dryrun')}
              className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-amber-900 underline underline-offset-4 hover:text-amber-700 whitespace-nowrap"
            >
              الانتقال إلى وضع المعاينة
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      {/* Connection Health Row (Reported by Chrome Devices — Tokens NEVER leave Chrome) */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs text-slate-500">المصدر — نظام المقام (admin.almaqamrc.com.sa/cars)</div>
              <div className={`mt-1 text-base font-bold ${maqamMeta.color}`}>
                {maqamMeta.label}
              </div>
              <div className="mt-1.5 break-all text-right font-mono text-xs text-slate-500" dir="ltr">
                {workspace.settings.maqamBaseUrl}{workspace.settings.maqamEndpointPath}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('account')}
              className="shrink-0 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
            >
              فحص المقام
            </button>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
            آخر نبضة اتصال من إضافة Chrome:{' '}
            <span className="font-mono tabular-nums text-slate-700">
              {formatArDateTime(primaryDevice?.lastHeartbeatAt)}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs text-slate-500">النظام المستهدف — Rental Gate (vendor.rentalgate.net)</div>
              <div className={`mt-1 text-base font-bold ${rgMeta.color}`}>
                {rgMeta.label}
              </div>
              <div className="mt-1.5 break-all text-right font-mono text-xs text-slate-500" dir="ltr">
                {workspace.settings.rgBaseUrl}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('account')}
              className="shrink-0 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
            >
              فحص Rental Gate
            </button>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
            حالة توثيق مسار التعديل:{' '}
            <span className="font-semibold text-slate-700">
              {workspace.settings.rgDocsConfirmed
                ? 'تم تأكيد المسار الرسمي'
                : 'بانتظار توثيق مسار تعديل المخزون من Network/API'}
            </span>
          </div>
        </div>
      </section>

      {/* Full KPI Grid — Tabular Numerals, Zero Pills */}
      <section aria-label="إحصائيات المخزون والمزامنة">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          <KpiCell
            label="السيارات المطابقة"
            value={matchedCars}
            sub={`من أصل ${workspace.maqamCars.length} في المقام`}
          />
          <KpiCell
            label="الفروع المطابقة"
            value={matchedBranches}
            sub={`من أصل ${workspace.maqamBranches.length} في المقام`}
          />
          <KpiCell
            label={lastRun ? 'السيارات التي تم تحديثها' : 'مؤهلة للتحديث (معاينة)'}
            value={updatedCount}
            tone="success"
            sub={lastRun ? 'في آخر تقرير مزامنة' : 'تنتظر تنفيذ المزامنة'}
          />
          <KpiCell
            label="سيارات لم تتغير"
            value={unchangedCount}
            sub="العدد متساوٍ بالفعل"
          />
          <KpiCell
            label="سيارات غير مطابقة"
            value={unmatchedCars}
            tone={unmatchedCars > 0 ? 'warning' : 'neutral'}
            sub="مستبعدة تلقائياً للحماية"
          />
          <KpiCell
            label="فروع غير مطابقة"
            value={unmatchedBranches}
            tone={unmatchedBranches > 0 ? 'warning' : 'neutral'}
            sub="يتطلب تأكيداً يدوياً"
          />
          <KpiCell
            label="عدد الأخطاء"
            value={errorCount}
            tone={errorCount > 0 ? 'danger' : 'neutral'}
            sub="أخطاء اتصال أو توثيق"
          />
          <KpiCell
            label="سيارات Rental Gate المحمية"
            value={dryRunPlan.filter((i) => i.status === 'rg_only_preserved').length}
            sub="غير موجودة في المقام — لا تُصفّر"
          />
        </div>
      </section>

      {/* Connected Chrome Devices Quick Summary */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">
            الأجهزة المتصلة بإضافة Chrome ({activeDevices.length})
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('devices')}
            className="text-xs font-semibold text-teal-700 hover:text-teal-900"
          >
            ربط جهاز جديد / إدارة المفاتيح
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          {activeDevices.length === 0 ? (
            <div className="px-5 py-6 text-sm text-slate-500">
              لم يتم ربط أي جهاز بعد. انتقل إلى «الأجهزة المتصلة (Chrome)» لإنشاء مفتاح ربط الجهاز.
            </div>
          ) : (
            activeDevices.slice(0, 4).map((dev) => (
              <div
                key={dev.id}
                className="flex flex-col gap-2 px-5 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="font-semibold text-slate-900">{dev.deviceName}</div>
                  <div className="text-xs text-slate-500">
                    {dev.browserInfo} ·{' '}
                    <span className={dev.autoSyncEnabled ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                      {dev.autoSyncEnabled ? 'مزامنة تلقائية كل 15 د' : 'مزامنة يدوية فقط'}
                    </span>
                  </div>
                </div>
                <div className="font-mono text-xs tabular-nums text-slate-500">
                  آخر نبضة: {formatArDateTime(dev.lastHeartbeatAt)}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Recent Operations Log */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">سجل العمليات والأخطاء الأخير</h3>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="text-xs font-semibold text-teal-700 hover:text-teal-900"
          >
            عرض التقارير الكاملة
          </button>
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
  value: number;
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

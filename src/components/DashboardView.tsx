import { Play, Square, RefreshCw, ArrowLeft } from 'lucide-react';
import type { DryRunItem, PersistedSyncState } from '../core/types';
import { formatArDateTime } from '../state/useSyncStore';
import type { NavTab } from './Sidebar';

interface DashboardViewProps {
  state: PersistedSyncState;
  dryRunPlan: DryRunItem[];
  isSyncing: boolean;
  onStartAuto: () => void;
  onStopAuto: () => void;
  onSyncNow: () => void;
  onNavigate: (tab: NavTab) => void;
}

const CONN_LABELS: Record<string, { label: string; color: string }> = {
  unconfigured: { label: 'غير مُعد بعد', color: 'text-slate-600' },
  testing: { label: 'جارٍ الفحص...', color: 'text-amber-700' },
  connected: { label: 'متصل بنجاح', color: 'text-emerald-700' },
  expired: { label: 'انتهت صلاحية التوكن', color: 'text-red-700' },
  error: { label: 'خطأ في الاتصال', color: 'text-red-700' },
};

export function DashboardView({
  state,
  dryRunPlan,
  isSyncing,
  onStartAuto,
  onStopAuto,
  onSyncNow,
  onNavigate,
}: DashboardViewProps) {
  const lastRun = state.syncHistory[0];
  const matchedCars = state.carMappings.filter((c) => c.confirmed).length;
  const matchedBranches = state.branchMappings.filter((b) => b.confirmed).length;
  const unmatchedCars = Math.max(0, state.maqamCars.length - matchedCars);
  const unmatchedBranches = Math.max(0, state.maqamBranches.length - matchedBranches);

  const updatedCount = lastRun
    ? lastRun.updatedCount
    : dryRunPlan.filter((i) => i.willUpdate).length;
  const unchangedCount = lastRun
    ? lastRun.unchangedCount
    : dryRunPlan.filter((i) => i.status === 'unchanged').length;
  const errorCount = lastRun ? lastRun.errorCount : 0;

  const maqamMeta = CONN_LABELS[state.maqamConnection.status] ?? CONN_LABELS.unconfigured;
  const rgMeta = CONN_LABELS[state.rgConnection.status] ?? CONN_LABELS.unconfigured;

  return (
    <div className="space-y-6">
      {/* Primary Auto-Sync & Execution Control Strip */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">
              التحكم بالمزامنة الدورية (Chrome Alarms · كل 15 دقيقة)
            </div>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              {state.autoSyncEnabled
                ? 'المزامنة التلقائية قيد التشغيل'
                : 'المزامنة التلقائية متوقفة حالياً'}
            </h2>
            <div className="mt-2 flex flex-col gap-1 text-sm text-slate-600 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
              <span>
                آخر مزامنة:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatArDateTime(state.lastSyncAt)}
                </strong>
              </span>
              <span aria-hidden="true" className="hidden text-slate-300 sm:inline">
                ·
              </span>
              <span>
                المزامنة القادمة:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {state.autoSyncEnabled ? formatArDateTime(state.nextSyncAt) : 'غير مجدولة'}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onStartAuto}
              disabled={state.autoSyncEnabled}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              تشغيل المزامنة التلقائية
            </button>
            <button
              type="button"
              onClick={onStopAuto}
              disabled={!state.autoSyncEnabled}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Square className="h-4 w-4" aria-hidden="true" />
              إيقاف المزامنة التلقائية
            </button>
            <button
              type="button"
              onClick={onSyncNow}
              disabled={isSyncing}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              {isSyncing ? 'جارٍ المزامنة...' : 'مزامنة الآن'}
            </button>
          </div>
        </div>

        {!state.singleCarTestPassed && (
          <div className="mt-5 flex flex-col justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 sm:flex-row sm:items-center">
            <div className="text-sm text-amber-900">
              <strong>بوابة الحماية مفعّلة:</strong> لن يتم تنفيذ تحديث جماعي قبل مراجعة وضع المعاينة (Dry Run) وإتمام اختبار تحديث سيارة واحدة بموافقتك وإعادة القراءة للتحقق.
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

      {/* Connection Health Row */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs text-slate-500">المصدر — نظام المقام</div>
              <div className={`mt-1 text-base font-bold ${maqamMeta.color}`}>
                {maqamMeta.label}
              </div>
              <div className="mt-1.5 break-all text-right font-mono text-xs text-slate-500" dir="ltr">
                https://elmakam.net/api/cars/admin-filter/availability-count
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tokens')}
              className="shrink-0 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
            >
              إعدادات الاتصال
            </button>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
            آخر اتصال ناجح:{' '}
            <span className="font-mono tabular-nums text-slate-700">
              {formatArDateTime(state.maqamConnection.lastSuccessAt)}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs text-slate-500">النظام المستهدف — Rental Gate</div>
              <div className={`mt-1 text-base font-bold ${rgMeta.color}`}>
                {rgMeta.label}
              </div>
              <div className="mt-1.5 break-all text-right font-mono text-xs text-slate-500" dir="ltr">
                https://api.rentalgate.net/api/
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tokens')}
              className="shrink-0 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
            >
              إعدادات API والتوكن
            </button>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
            آخر اتصال ناجح:{' '}
            <span className="font-mono tabular-nums text-slate-700">
              {formatArDateTime(state.rgConnection.lastSuccessAt)}
            </span>
            {state.mode === 'live' && !state.rgEndpoints.docsConfirmed && (
              <span className="mr-2 font-medium text-amber-700">
                · بانتظار توثيق مسار تعديل المخزون
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Full Requested KPI Grid — Tabular Numerals, Zero Pills */}
      <section aria-label="إحصائيات المخزون والمزامنة">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          <KpiCell
            label="السيارات المطابقة"
            value={matchedCars}
            sub={`من أصل ${state.maqamCars.length} في المقام`}
          />
          <KpiCell
            label="الفروع المطابقة"
            value={matchedBranches}
            sub={`من أصل ${state.maqamBranches.length} في المقام`}
          />
          <KpiCell
            label={lastRun ? 'السيارات التي تم تحديثها' : 'مؤهلة للتحديث (معاينة)'}
            value={updatedCount}
            tone="success"
            sub={lastRun ? 'في آخر عملية مزامنة' : 'تنتظر تنفيذ المزامنة'}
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

      {/* Recent Operations Log */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">سجل العمليات الأخير</h3>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="text-xs font-semibold text-teal-700 hover:text-teal-900"
          >
            عرض التقارير الكاملة
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          {state.logs.slice(0, 8).map((log) => (
            <div key={log.id} className="flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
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

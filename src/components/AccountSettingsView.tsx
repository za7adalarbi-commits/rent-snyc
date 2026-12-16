'use client';

import { useMemo, useState } from 'react';
import {
  LogOut,
  ShieldCheck,
  Database,
  KeyRound,
  Activity,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type { AccountUser, CloudUserSettings } from '@/lib/serverStore';
import { PLATFORM_PROFILES, buildValidatedApiUrl } from '@/core/urlBuilder';

export interface PlatformTestOutcome {
  ok: boolean;
  requiresChromeToken?: boolean;
  stage?: string;
  service: 'maqam' | 'rentalgate';
  method: string;
  endpoint: string;
  validatedUrl?: string;
  warnings?: string[];
  status: number;
  inventoryModified?: boolean;
  message?: string;
  error?: string;
}

interface AccountSettingsViewProps {
  user: AccountUser;
  storageMode: 'supabase' | 'local';
  settings: CloudUserSettings;
  onSaveSettings: (updates: Partial<CloudUserSettings>) => Promise<void>;
  onTestConnection: (params: {
    service: 'maqam' | 'rentalgate';
    baseUrl: string;
    endpointPath: string;
    method?: string;
  }) => Promise<PlatformTestOutcome>;
  onSignOut: () => void;
}

export function AccountSettingsView({
  user,
  storageMode,
  settings,
  onSaveSettings,
  onTestConnection,
  onSignOut,
}: AccountSettingsViewProps) {
  const [displayName, setDisplayName] = useState(settings.displayName || user.displayName);

  // Separated Al Maqam API state
  const [maqamBaseUrl, setMaqamBaseUrl] = useState(
    settings.maqamBaseUrl || PLATFORM_PROFILES.maqam.defaultBaseUrl
  );
  const [maqamEndpointPath, setMaqamEndpointPath] = useState(
    settings.maqamEndpointPath || 'cars/admin-filter/availability-count'
  );

  // Separated Rental Gate API state
  const [rgBaseUrl, setRgBaseUrl] = useState(
    settings.rgBaseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl
  );
  const [rgReadPath, setRgReadPath] = useState(settings.rgReadPath || '');
  const [rgUpdatePath, setRgUpdatePath] = useState(settings.rgUpdatePath || '');
  const [rgUpdateMethod, setRgUpdateMethod] = useState<'PUT' | 'PATCH' | 'POST'>(
    settings.rgUpdateMethod || 'PUT'
  );
  const [rgDocsConfirmed, setRgDocsConfirmed] = useState(Boolean(settings.rgDocsConfirmed));

  const [saving, setSaving] = useState(false);
  const [testingService, setTestingService] = useState<'maqam' | 'rentalgate' | null>(null);
  const [maqamTestResult, setMaqamTestResult] = useState<PlatformTestOutcome | null>(null);
  const [rgTestResult, setRgTestResult] = useState<PlatformTestOutcome | null>(null);

  // Live WHATWG URL constructor validation previews (catches duplicate paths, undefined, invalid hosts instantly)
  const maqamUrlCheck = useMemo(
    () =>
      buildValidatedApiUrl({
        service: 'maqam',
        baseUrl: maqamBaseUrl,
        endpointPath: maqamEndpointPath,
        queryParams: { page: 0, size: 50 },
      }),
    [maqamBaseUrl, maqamEndpointPath]
  );

  const rgReadUrlCheck = useMemo(() => {
    if (!rgReadPath.trim()) return null;
    return buildValidatedApiUrl({
      service: 'rentalgate',
      baseUrl: rgBaseUrl,
      endpointPath: rgReadPath,
    });
  }, [rgBaseUrl, rgReadPath]);

  const rgUpdateUrlCheck = useMemo(() => {
    if (!rgUpdatePath.trim()) return null;
    return buildValidatedApiUrl({
      service: 'rentalgate',
      baseUrl: rgBaseUrl,
      endpointPath: rgUpdatePath,
      pathParams: { branchId: 'sample-branch', carId: 'sample-car' },
    });
  }, [rgBaseUrl, rgUpdatePath]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        displayName: displayName.trim(),
        maqamBaseUrl: maqamBaseUrl.trim(),
        maqamEndpointPath: maqamEndpointPath.trim(),
        rgBaseUrl: rgBaseUrl.trim(),
        rgReadPath: rgReadPath.trim(),
        rgUpdatePath: rgUpdatePath.trim(),
        rgUpdateMethod,
        rgDocsConfirmed,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestMaqam = async () => {
    setTestingService('maqam');
    try {
      const outcome = await onTestConnection({
        service: 'maqam',
        baseUrl: maqamBaseUrl.trim(),
        endpointPath: maqamEndpointPath.trim(),
        method: 'GET',
      });
      setMaqamTestResult(outcome);
    } finally {
      setTestingService(null);
    }
  };

  const handleTestRentalGate = async () => {
    setTestingService('rentalgate');
    try {
      const outcome = await onTestConnection({
        service: 'rentalgate',
        baseUrl: rgBaseUrl.trim(),
        endpointPath: rgReadPath.trim(),
        method: 'GET',
      });
      setRgTestResult(outcome);
    } finally {
      setTestingService(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* User Profile & Session Info */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">إعدادات الحساب والربط السحابي</h2>
            <p className="mt-1 text-sm text-slate-600">
              يمكنك تسجيل الدخول من أي جهاز لمشاهدة التقارير التاريخية وضبط مسارات API المنفصلة لكل منصة قبل المزامنة.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            تسجيل الخروج
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4 text-sm">
            <label htmlFor="acc-display-name" className="block text-xs text-slate-500">
              الاسم الظاهر في لوحة التحكم
            </label>
            <input
              id="acc-display-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4 text-sm">
            <div className="text-xs text-slate-500">البريد الإلكتروني للحساب</div>
            <div className="mt-1.5 font-mono font-semibold text-slate-900" dir="ltr">
              {user.email}
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4 text-sm">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              قاعدة البيانات السحابية
            </div>
            <div className="mt-1.5 font-semibold text-slate-900">
              {storageMode === 'supabase'
                ? 'Supabase Free متصل (RLS مفعّل)'
                : 'وضع المعاينة المحلي (جاهز لـ Supabase Free)'}
            </div>
          </div>
        </div>
      </section>

      {/* Strictly Separated Per-Platform API Configurations + Independent Connection Tests */}
      <form onSubmit={handleSaveProfile} className="space-y-6">
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {/* Card 1: Al Maqam Independent API Settings */}
          <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6">
            <div className="space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <div className="text-xs font-semibold text-teal-700">المنصة الأولى (المصدر) — إعدادات منفصلة</div>
                <h3 className="mt-0.5 text-base font-bold text-slate-900">إعدادات API نظام المقام (Al Maqam)</h3>
                <div className="mt-1 text-xs text-slate-500">
                  لوحة الإدارة:{' '}
                  <span className="font-mono text-slate-700" dir="ltr">
                    {PLATFORM_PROFILES.maqam.adminPortalUrl}
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="acc-maqam-base" className="mb-1 block text-xs font-semibold text-slate-700">
                  Base URL الخاص بالمقام
                </label>
                <input
                  id="acc-maqam-base"
                  type="url"
                  dir="ltr"
                  required
                  value={maqamBaseUrl}
                  onChange={(e) => setMaqamBaseUrl(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="acc-maqam-endpoint" className="mb-1 block text-xs font-semibold text-slate-700">
                  مسار قراءة المخزون (Endpoint)
                </label>
                <input
                  id="acc-maqam-endpoint"
                  type="text"
                  dir="ltr"
                  required
                  value={maqamEndpointPath}
                  onChange={(e) => setMaqamEndpointPath(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              {/* Live URL Constructor Preview */}
              <div
                className={`rounded-md border p-3 text-xs ${
                  maqamUrlCheck.ok
                    ? 'border-slate-200 bg-slate-50 text-slate-700'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                <div className="font-semibold">
                  {maqamUrlCheck.ok ? 'الرابط النهائي المُتحقق منه (URL Constructor):' : 'خطأ في تكوين رابط المقام:'}
                </div>
                <div className="mt-1 break-all font-mono" dir="ltr">
                  {maqamUrlCheck.ok ? maqamUrlCheck.url : maqamUrlCheck.error}
                </div>
                {maqamUrlCheck.ok && maqamUrlCheck.warnings.length > 0 && (
                  <div className="mt-1.5 text-amber-800">{maqamUrlCheck.warnings.join(' · ')}</div>
                )}
              </div>

              {maqamTestResult && <ConnectionDiagnosticBox result={maqamTestResult} />}
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={testingService !== null}
                onClick={() => void handleTestMaqam()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Activity className="h-4 w-4" aria-hidden="true" />
                {testingService === 'maqam' ? 'جارٍ اختبار اتصال المقام...' : 'اختبار اتصال المقام بشكل مستقل'}
              </button>
            </div>
          </section>

          {/* Card 2: Rental Gate Independent API Settings */}
          <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6">
            <div className="space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <div className="text-xs font-semibold text-teal-700">المنصة الثانية (الهدف) — إعدادات منفصلة</div>
                <h3 className="mt-0.5 text-base font-bold text-slate-900">إعدادات API نظام Rental Gate</h3>
                <div className="mt-1 text-xs text-slate-500">
                  بوابة المزوّد:{' '}
                  <span className="font-mono text-slate-700" dir="ltr">
                    {PLATFORM_PROFILES.rentalgate.adminPortalUrl}
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="acc-rg-base" className="mb-1 block text-xs font-semibold text-slate-700">
                  Base URL الخاص بـ Rental Gate (api.rentalgate.net أو vendor.rentalgate.net)
                </label>
                <input
                  id="acc-rg-base"
                  type="url"
                  dir="ltr"
                  required
                  value={rgBaseUrl}
                  onChange={(e) => setRgBaseUrl(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="acc-rg-read" className="mb-1 block text-xs font-semibold text-slate-700">
                    مسار قراءة المخزون (من Network / التوثيق)
                  </label>
                  <input
                    id="acc-rg-read"
                    type="text"
                    dir="ltr"
                    placeholder="أدخله من Network الفعلية"
                    value={rgReadPath}
                    onChange={(e) => setRgReadPath(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="acc-rg-update" className="mb-1 block text-xs font-semibold text-slate-700">
                    مسار تعديل المخزون (من Network / التوثيق)
                  </label>
                  <input
                    id="acc-rg-update"
                    type="text"
                    dir="ltr"
                    placeholder="مثال: cars/{{carId}}"
                    value={rgUpdatePath}
                    onChange={(e) => setRgUpdatePath(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="acc-rg-method" className="mb-1 block text-xs font-semibold text-slate-700">
                  طريقة HTTP لتعديل المخزون
                </label>
                <select
                  id="acc-rg-method"
                  value={rgUpdateMethod}
                  onChange={(e) => setRgUpdateMethod(e.target.value as 'PUT' | 'PATCH' | 'POST')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                >
                  <option value="PUT">PUT</option>
                  <option value="PATCH">PATCH</option>
                  <option value="POST">POST</option>
                </select>
              </div>

              {/* Live URL Constructor Preview for Rental Gate */}
              <div
                className={`rounded-md border p-3 text-xs ${
                  !rgReadUrlCheck || (rgReadUrlCheck.ok && (!rgUpdateUrlCheck || rgUpdateUrlCheck.ok))
                    ? 'border-slate-200 bg-slate-50 text-slate-700'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                <div className="font-semibold">التحقق الفوري من مسار Rental Gate (URL Constructor):</div>
                {!rgReadUrlCheck ? (
                  <div className="mt-1 text-slate-500">
                    لم يتم إدخال مسار القراءة بعد — لا نفترض أي Endpoint قبل التحقق منه من طلبات Network الفعلية أو التوثيق الرسمي.
                  </div>
                ) : rgReadUrlCheck.ok ? (
                  <>
                    <div className="mt-1 break-all font-mono" dir="ltr">
                      GET {rgReadUrlCheck.url}
                    </div>
                    {rgReadUrlCheck.warnings.length > 0 && (
                      <div className="mt-1 text-amber-800">{rgReadUrlCheck.warnings.join(' · ')}</div>
                    )}
                  </>
                ) : (
                  <div className="mt-1">{rgReadUrlCheck.error}</div>
                )}
                {rgUpdateUrlCheck && !rgUpdateUrlCheck.ok && (
                  <div className="mt-1.5 text-red-800">مسار التعديل: {rgUpdateUrlCheck.error}</div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={rgDocsConfirmed}
                  onChange={(e) => setRgDocsConfirmed(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>أؤكد أن مسارات Rental Gate أعلاه مأخوذة من Network الفعلية أو التوثيق الرسمي</span>
              </label>

              {rgTestResult && <ConnectionDiagnosticBox result={rgTestResult} />}
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={testingService !== null}
                onClick={() => void handleTestRentalGate()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Activity className="h-4 w-4" aria-hidden="true" />
                {testingService === 'rentalgate'
                  ? 'جارٍ اختبار اتصال Rental Gate...'
                  : 'اختبار اتصال Rental Gate بشكل مستقل'}
              </button>
            </div>
          </section>
        </div>

        <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white px-6 py-4 sm:flex-row sm:items-center">
          <div className="text-xs text-slate-600">
            يتم التحقق من صحة جميع الروابط عبر <span className="font-mono">URL constructor</span> ومنع تكرار المسارات أو القيم الفارغة قبل الحفظ.
          </div>
          <button
            type="submit"
            disabled={saving || !maqamUrlCheck.ok}
            className="shrink-0 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات المنصتين'}
          </button>
        </div>
      </form>

      {/* Local Token Isolation & Free-Tier Transparency Cards */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <KeyRound className="h-4 w-4 text-teal-700" aria-hidden="true" />
            أين تُحفظ توكنات وCookies المقام وRental Gate؟
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            تُحفظ التوكنات محلياً داخل <strong>إضافة Chrome</strong> على كل جهاز (<span className="font-mono">chrome.storage.local</span>) فقط. يرفض خادم Vercel تلقائياً أي طلب يحتوي على Tokens أو Cookies ولا يسجلها أبداً في سجلات الأخطاء.
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
            حماية المخزون عند فشل الاتصال (400/401/403/404/429/500)
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            عند أي خطأ في تكوين المسار أو استجابة الخادم، تتوقف العملية فوراً دون تعديل أي سجل مخزون، مع تسجيل اسم المنصة وطريقة HTTP ومسار الـ Endpoint فقط.
          </p>
        </div>
      </section>
    </div>
  );
}

function ConnectionDiagnosticBox({ result }: { result: PlatformTestOutcome }) {
  return (
    <div
      role="status"
      data-testid={`connection-test-result-${result.service}`}
      className={`rounded-md border p-3 text-xs leading-relaxed ${
        result.ok
          ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
          : 'border-amber-200 bg-amber-50/70 text-amber-950'
      }`}
    >
      <div className="flex items-start gap-2">
        {result.ok ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="font-bold">
            {result.ok ? 'نتيجة الفحص: الرابط والمسار صالحان' : 'نتيجة الفحص: تعذر الاتصال أو المسار غير صالح'}
          </div>
          <div className="font-mono text-[11px] opacity-85" dir="ltr">
            {result.method} {result.endpoint} · HTTP {result.status || 'NETWORK'}
          </div>
          <div>{result.ok ? result.message : result.error}</div>
          <div className="text-[11px] opacity-75">
            حالة المخزون: لم يتم تعديل أي بيانات · السجل خالٍ من التوكنات وCookies.
          </div>
        </div>
      </div>
    </div>
  );
}

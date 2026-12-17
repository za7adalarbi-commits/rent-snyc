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
  Wand2,
  ShieldAlert,
  PlayCircle,
} from 'lucide-react';
import type { AccountUser, CloudUserSettings } from '@/lib/serverStore';
import {
  PLATFORM_PROFILES,
  buildValidatedApiUrl,
  splitAccidentalMethodAndPath,
} from '@/core/urlBuilder';
import type { SourceDiagnosticReport } from '@/core/diagnosticProbe';

export type PlatformTestOutcome = SourceDiagnosticReport & {
  stage?: string;
  endpoint?: string;
  status?: number;
  message?: string;
  error?: string | null;
};

interface AccountSettingsViewProps {
  user: AccountUser;
  storageMode: 'supabase' | 'local';
  settings: CloudUserSettings;
  onSaveSettings: (updates: Partial<CloudUserSettings>) => Promise<void>;
  onTestConnection: (params: {
    service: 'maqam' | 'rentalgate';
    baseUrl: string;
    path: string;
    method: 'GET';
    queryParams: Record<string, string | number>;
  }) => Promise<PlatformTestOutcome>;
  onSignOut: () => void;
}

const ERROR_CATEGORY_LABELS: Record<string, string> = {
  none: 'لا يوجد خطأ — نجحت القراءة',
  url_error: 'خطأ في تركيب الرابط أو المسار (URL/Path)',
  auth_error: 'خطأ مصادقة / صلاحيات (Authentication)',
  transient_server_error: 'خطأ خادم مؤقت (502/503/504 — قابل لإعادة محدودة)',
  server_error: 'خطأ داخلي في الخادم (Server 5xx)',
  rate_limit: 'تجاوز حد الطلبات (HTTP 429)',
  network_error: 'خطأ شبكة أو مهلة اتصال (Timeout/Network)',
};

const AUTH_STATUS_LABELS: Record<string, string> = {
  authenticated_verified: 'مصادق بنجاح ومُتحقق منه',
  missing_credentials: 'بانتظار بيانات اعتماد الخادم / إضافة Chrome',
  scheme_unverified: 'آلية المصادقة غير مؤكَّدة (لم يُفترض Bearer)',
  auth_rejected: 'مرفوض من الخادم (راجع الترويسة أو الجلسة)',
  not_tested_url_invalid: 'لم تُختبر بسبب خطأ في الرابط أو المسار',
};

export function AccountSettingsView({
  user,
  storageMode,
  settings,
  onSaveSettings,
  onTestConnection,
  onSignOut,
}: AccountSettingsViewProps) {
  const [displayName, setDisplayName] = useState(settings.displayName || user.displayName);

  // Separated Al Maqam API state (Method locked to GET; Path and Query strictly separated)
  const [maqamBaseUrl, setMaqamBaseUrl] = useState(
    settings.maqamBaseUrl || PLATFORM_PROFILES.maqam.defaultBaseUrl
  );
  const [maqamPath, setMaqamPath] = useState(
    settings.maqamEndpointPath || PLATFORM_PROFILES.maqam.defaultReadPath
  );
  const [maqamPage, setMaqamPage] = useState('0');
  const [maqamSize, setMaqamSize] = useState('50');

  // Separated Rental Gate API state (Method locked to GET for read; Path and Query strictly separated)
  const [rgBaseUrl, setRgBaseUrl] = useState(
    settings.rgBaseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl
  );
  const [rgReadPath, setRgReadPath] = useState(
    settings.rgReadPath || PLATFORM_PROFILES.rentalgate.defaultReadPath
  );
  const [rgPage, setRgPage] = useState('0');
  const [rgSize, setRgSize] = useState('20');
  const [rgUpdatePath, setRgUpdatePath] = useState(settings.rgUpdatePath || '');
  const [rgUpdateMethod, setRgUpdateMethod] = useState<'PUT' | 'PATCH' | 'POST'>(
    settings.rgUpdateMethod || 'PUT'
  );
  const [rgDocsConfirmed, setRgDocsConfirmed] = useState(Boolean(settings.rgDocsConfirmed));

  const [saving, setSaving] = useState(false);
  const [testingService, setTestingService] = useState<'maqam' | 'rentalgate' | 'both' | null>(null);
  const [maqamTestResult, setMaqamTestResult] = useState<PlatformTestOutcome | null>(null);
  const [rgTestResult, setRgTestResult] = useState<PlatformTestOutcome | null>(null);

  // Live WHATWG URL + URLSearchParams validation previews
  const maqamUrlCheck = useMemo(
    () =>
      buildValidatedApiUrl({
        service: 'maqam',
        baseUrl: maqamBaseUrl,
        method: 'GET',
        endpointPath: maqamPath,
        queryParams: { page: maqamPage, size: maqamSize },
      }),
    [maqamBaseUrl, maqamPath, maqamPage, maqamSize]
  );

  const rgReadUrlCheck = useMemo(
    () =>
      buildValidatedApiUrl({
        service: 'rentalgate',
        baseUrl: rgBaseUrl,
        method: 'GET',
        endpointPath: rgReadPath,
        queryParams: { page: rgPage, size: rgSize },
      }),
    [rgBaseUrl, rgReadPath, rgPage, rgSize]
  );

  const rgUpdateUrlCheck = useMemo(() => {
    if (!rgUpdatePath.trim()) return null;
    return buildValidatedApiUrl({
      service: 'rentalgate',
      baseUrl: rgBaseUrl,
      method: rgUpdateMethod,
      endpointPath: rgUpdatePath,
      pathParams: { branchId: 'sample-branch', carId: 'sample-car' },
    });
  }, [rgBaseUrl, rgUpdatePath, rgUpdateMethod]);

  // Helper to separate accidentally pasted "GET /cars/search?page=0&size=20" into clean Path + Query
  const handleFixAccidentalPath = (service: 'maqam' | 'rentalgate') => {
    const raw = service === 'maqam' ? maqamPath : rgReadPath;
    const parsed = splitAccidentalMethodAndPath(raw);
    if (service === 'maqam') {
      setMaqamPath(parsed.cleanPath || PLATFORM_PROFILES.maqam.defaultReadPath);
      if (parsed.queryParams.page !== undefined) setMaqamPage(parsed.queryParams.page);
      if (parsed.queryParams.size !== undefined) setMaqamSize(parsed.queryParams.size);
    } else {
      setRgReadPath(parsed.cleanPath || PLATFORM_PROFILES.rentalgate.defaultReadPath);
      if (parsed.queryParams.page !== undefined) setRgPage(parsed.queryParams.page);
      if (parsed.queryParams.size !== undefined) setRgSize(parsed.queryParams.size);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        displayName: displayName.trim(),
        maqamBaseUrl: maqamBaseUrl.trim(),
        maqamEndpointPath: maqamPath.trim(),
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
        baseUrl: maqamBaseUrl,
        path: maqamPath,
        method: 'GET',
        queryParams: { page: maqamPage, size: maqamSize },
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
        baseUrl: rgBaseUrl,
        path: rgReadPath,
        method: 'GET',
        queryParams: { page: rgPage, size: rgSize },
      });
      setRgTestResult(outcome);
    } finally {
      setTestingService(null);
    }
  };

  const handleTestBothReadOnly = async () => {
    setTestingService('both');
    try {
      const [rgOutcome, maqamOutcome] = await Promise.all([
        onTestConnection({
          service: 'rentalgate',
          baseUrl: rgBaseUrl,
          path: rgReadPath,
          method: 'GET',
          queryParams: { page: rgPage, size: rgSize },
        }),
        onTestConnection({
          service: 'maqam',
          baseUrl: maqamBaseUrl,
          path: maqamPath,
          method: 'GET',
          queryParams: { page: maqamPage, size: maqamSize },
        }),
      ]);
      setRgTestResult(rgOutcome);
      setMaqamTestResult(maqamOutcome);
    } finally {
      setTestingService(null);
    }
  };

  // 6 strict readiness criteria (NEVER satisfied just by URL syntax!)
  const readinessChecks = [
    {
      label: '1. نجاح الاتصال الفعلي بـ Rental Gate',
      passed: Boolean(rgTestResult?.ok && rgTestResult.httpStatus >= 200 && rgTestResult.httpStatus < 300),
      detail: rgTestResult
        ? rgTestResult.ok
          ? `HTTP ${rgTestResult.httpStatus}`
          : `HTTP ${rgTestResult.httpStatus || 'NETWORK'} (${ERROR_CATEGORY_LABELS[rgTestResult.errorCategory] || rgTestResult.errorCategory})`
        : 'بانتظار تشغيل التشخيص الآمن',
    },
    {
      label: '2. نجاح قراءة بيانات السيارات والمخزون (Rental Gate)',
      passed: Boolean(rgTestResult?.ok && rgTestResult.dataReadSucceeded),
      detail: rgTestResult?.ok
        ? `${rgTestResult.paginationStatus.recordsFetched} سجل · ${rgTestResult.paginationStatus.pagesRead} صفحة`
        : 'لم تُقرأ بيانات بعد',
    },
    {
      label: '3. نجاح الاتصال الفعلي بـ Al Maqam',
      passed: Boolean(maqamTestResult?.ok && maqamTestResult.httpStatus >= 200 && maqamTestResult.httpStatus < 300),
      detail: maqamTestResult
        ? maqamTestResult.ok
          ? `HTTP ${maqamTestResult.httpStatus}`
          : `HTTP ${maqamTestResult.httpStatus || 'NETWORK'} (${ERROR_CATEGORY_LABELS[maqamTestResult.errorCategory] || maqamTestResult.errorCategory})`
        : 'بانتظار تشغيل التشخيص الآمن',
    },
    {
      label: '4. قراءة بيانات المخزون من المصدرين معاً',
      passed: Boolean(rgTestResult?.ok && rgTestResult.dataReadSucceeded && maqamTestResult?.ok && maqamTestResult.dataReadSucceeded),
      detail:
        rgTestResult?.ok && maqamTestResult?.ok
          ? 'تمت القراءة من المصدرين'
          : 'يجب نجاح القراءة الفعلية من المصدرين قبل أي مزامنة',
    },
    {
      label: '5. عرض عدد السجلات المسترجعة وعدد الصفحات',
      passed: Boolean(
        rgTestResult?.ok &&
          maqamTestResult?.ok &&
          rgTestResult.paginationStatus.pagesRead > 0 &&
          maqamTestResult.paginationStatus.pagesRead > 0
      ),
      detail: `RG: ${rgTestResult?.paginationStatus.recordsFetched ?? 0} سجل (${rgTestResult?.paginationStatus.pagesRead ?? 0} ص) · المقام: ${maqamTestResult?.paginationStatus.recordsFetched ?? 0} سجل (${maqamTestResult?.paginationStatus.pagesRead ?? 0} ص)`,
    },
    {
      label: '6. عدم تعديل أي بيانات مخزون خلال الفحص (Read-Only)',
      passed: true,
      detail: 'مُطبق إجبارياً — GET فقط · صفر PATCH/PUT · المزامنة التلقائية متوقفة',
    },
  ];

  const allSixPassed = readinessChecks.every((c) => c.passed);

  return (
    <div className="space-y-6">
      {/* Safe Diagnostic Mode Enforcement Banner */}
      <section
        data-testid="safe-diagnostic-banner"
        className="rounded-lg border border-teal-200 bg-teal-50/70 p-5"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-teal-950">
              <ShieldAlert className="h-4 w-4 text-teal-700" aria-hidden="true" />
              وضع التشخيص الآمن مفعّل (Read-Only — قراءة فقط)
            </div>
            <p className="text-xs leading-relaxed text-teal-900">
              جميع الفحوصات هنا ترسل طلبات <strong className="font-mono">GET</strong> فقط دون إرسال أي <span className="font-mono">PATCH</span> أو <span className="font-mono">PUT</span> ودون تعديل أي مخزون أو تشغيل المزامنة التلقائية. لا يُعتبر الاتصال ناجحاً بمجرد صحة الرابط شكلياً حتى تُقرأ بيانات المخزون الفعلية من المصدرين.
            </p>
          </div>
          <button
            type="button"
            disabled={testingService !== null}
            onClick={() => void handleTestBothReadOnly()}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
          >
            <PlayCircle className="h-4 w-4" aria-hidden="true" />
            {testingService === 'both'
              ? 'جارٍ تشخيص المصدرين (قراءة فقط)...'
              : 'تشغيل التشخيص الآمن للمصدرين معاً (GET فقط)'}
          </button>
        </div>

        {/* 6-Point Strict Readiness Matrix */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-teal-200/70 pt-4 md:grid-cols-2 xl:grid-cols-3">
          {readinessChecks.map((item) => (
            <div
              key={item.label}
              className={`rounded-md border px-3 py-2 text-xs ${
                item.passed
                  ? 'border-emerald-200 bg-white text-emerald-950'
                  : 'border-slate-200 bg-white/80 text-slate-800'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                {item.passed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                )}
                <span>{item.label}</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600">{item.detail}</div>
            </div>
          ))}
        </div>

        <div className="mt-3 text-xs font-semibold text-teal-950">
          {allSixPassed
            ? 'اكتملت الشروط الستة بنجاح — يمكنك الآن منح موافقة صريحة لتفعيل المزامنة الفعلية أو التلقائية.'
            : 'المزامنة الفعلية والتلقائية موقوفة بانتظار إثبات الاتصال الفعلي وقراءة البيانات من المصدرين وموافقتك الصريحة.'}
        </div>
      </section>

      {/* User Profile & Session Info */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">إعدادات الحساب والربط السحابي</h2>
            <p className="mt-1 text-sm text-slate-600">
              فصل تام بين <span className="font-mono">Base URL</span> و<span className="font-mono">Method</span> و<span className="font-mono">Path</span> و<span className="font-mono">Query Parameters</span> لكل منصة.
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

      {/* Strictly Separated Per-Platform API Configurations + Read-Only Safe Diagnostics */}
      <form onSubmit={handleSaveProfile} className="space-y-6">
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {/* Card 1: Rental Gate Independent Read-Only Diagnostic Settings */}
          <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6">
            <div className="space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <div className="text-xs font-semibold text-teal-700">المصدر الأول — إعدادات منفصلة تماماً</div>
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
                  Base URL الخاص بـ Rental Gate (بدون Path)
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

              {/* Strictly separated Method + Path + Query Parameters */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="acc-rg-read-method" className="mb-1 block text-xs font-semibold text-slate-700">
                    Method (قراءة)
                  </label>
                  <input
                    id="acc-rg-read-method"
                    type="text"
                    dir="ltr"
                    readOnly
                    value="GET"
                    className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-center font-mono text-xs font-bold text-teal-800"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="acc-rg-read" className="mb-1 block text-xs font-semibold text-slate-700">
                    Path فقط (بدون GET أو مسافات — مثال: /cars/search)
                  </label>
                  <input
                    id="acc-rg-read"
                    type="text"
                    dir="ltr"
                    required
                    placeholder="/cars/search"
                    value={rgReadPath}
                    onChange={(e) => setRgReadPath(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="acc-rg-page" className="mb-1 block text-xs font-semibold text-slate-700">
                    Query: page
                  </label>
                  <input
                    id="acc-rg-page"
                    type="number"
                    min={0}
                    dir="ltr"
                    value={rgPage}
                    onChange={(e) => setRgPage(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="acc-rg-size" className="mb-1 block text-xs font-semibold text-slate-700">
                    Query: size
                  </label>
                  <input
                    id="acc-rg-size"
                    type="number"
                    min={1}
                    max={200}
                    dir="ltr"
                    value={rgSize}
                    onChange={(e) => setRgSize(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900"
                  />
                </div>
              </div>

              {/* Live URL + URLSearchParams Constructor Preview for Rental Gate */}
              <div
                data-testid="rg-url-preview"
                className={`rounded-md border p-3 text-xs ${
                  rgReadUrlCheck.ok
                    ? 'border-slate-200 bg-slate-50 text-slate-700'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {rgReadUrlCheck.ok
                      ? 'الرابط النهائي عبر URL & URLSearchParams:'
                      : 'خطأ في تكوين مسار Rental Gate:'}
                  </span>
                  {!rgReadUrlCheck.ok &&
                    (rgReadUrlCheck.code === 'HTTP_METHOD_IN_PATH' ||
                      rgReadUrlCheck.code === 'INVALID_PATH_WHITESPACE') && (
                      <button
                        type="button"
                        onClick={() => handleFixAccidentalPath('rentalgate')}
                        className="inline-flex items-center gap-1 rounded bg-red-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-800"
                      >
                        <Wand2 className="h-3 w-3" aria-hidden="true" />
                        فصل Method عن المسار تلقائياً
                      </button>
                    )}
                </div>
                <div className="mt-1 break-all font-mono" dir="ltr">
                  {rgReadUrlCheck.ok ? `GET ${rgReadUrlCheck.url}` : rgReadUrlCheck.error}
                </div>
                {rgReadUrlCheck.ok && rgReadUrlCheck.warnings.length > 0 && (
                  <div className="mt-1 text-amber-800">{rgReadUrlCheck.warnings.join(' · ')}</div>
                )}
              </div>

              {/* Write endpoint config (kept disabled from execution during Safe Diagnostic Mode) */}
              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="acc-rg-update" className="mb-1 block text-xs font-semibold text-slate-700">
                    مسار تعديل المخزون (موقوف أثناء التشخيص)
                  </label>
                  <input
                    id="acc-rg-update"
                    type="text"
                    dir="ltr"
                    placeholder="مثال: /cars/{{carId}}"
                    value={rgUpdatePath}
                    onChange={(e) => setRgUpdatePath(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="acc-rg-method" className="mb-1 block text-xs font-semibold text-slate-700">
                    Method للتعديل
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
              </div>
              {rgUpdateUrlCheck && !rgUpdateUrlCheck.ok && (
                <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">
                  مسار التعديل: {rgUpdateUrlCheck.error}
                </div>
              )}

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
                  ? 'جارٍ تشخيص Rental Gate (قراءة فقط)...'
                  : 'اختبار اتصال Rental Gate بشكل مستقل (GET فقط)'}
              </button>
            </div>
          </section>

          {/* Card 2: Al Maqam Independent Read-Only Diagnostic Settings */}
          <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6">
            <div className="space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <div className="text-xs font-semibold text-teal-700">المصدر الثاني — إعدادات منفصلة تماماً</div>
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
                  Base URL الخاص بالمقام (بدون تكرار /api)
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="acc-maqam-method" className="mb-1 block text-xs font-semibold text-slate-700">
                    Method (قراءة)
                  </label>
                  <input
                    id="acc-maqam-method"
                    type="text"
                    dir="ltr"
                    readOnly
                    value="GET"
                    className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-center font-mono text-xs font-bold text-teal-800"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="acc-maqam-endpoint" className="mb-1 block text-xs font-semibold text-slate-700">
                    Path فقط (المسار الأصلي دون تغيير)
                  </label>
                  <input
                    id="acc-maqam-endpoint"
                    type="text"
                    dir="ltr"
                    required
                    value={maqamPath}
                    onChange={(e) => setMaqamPath(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="acc-maqam-page" className="mb-1 block text-xs font-semibold text-slate-700">
                    Query: page
                  </label>
                  <input
                    id="acc-maqam-page"
                    type="number"
                    min={0}
                    dir="ltr"
                    value={maqamPage}
                    onChange={(e) => setMaqamPage(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="acc-maqam-size" className="mb-1 block text-xs font-semibold text-slate-700">
                    Query: size
                  </label>
                  <input
                    id="acc-maqam-size"
                    type="number"
                    min={1}
                    max={200}
                    dir="ltr"
                    value={maqamSize}
                    onChange={(e) => setMaqamSize(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-mono text-xs text-slate-900"
                  />
                </div>
              </div>

              {/* Live URL + URLSearchParams Constructor Preview for Al Maqam */}
              <div
                data-testid="maqam-url-preview"
                className={`rounded-md border p-3 text-xs ${
                  maqamUrlCheck.ok
                    ? 'border-slate-200 bg-slate-50 text-slate-700'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {maqamUrlCheck.ok
                      ? 'الرابط النهائي عبر URL & URLSearchParams:'
                      : 'خطأ في تكوين رابط المقام:'}
                  </span>
                  {!maqamUrlCheck.ok &&
                    (maqamUrlCheck.code === 'HTTP_METHOD_IN_PATH' ||
                      maqamUrlCheck.code === 'INVALID_PATH_WHITESPACE') && (
                      <button
                        type="button"
                        onClick={() => handleFixAccidentalPath('maqam')}
                        className="inline-flex items-center gap-1 rounded bg-red-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-800"
                      >
                        <Wand2 className="h-3 w-3" aria-hidden="true" />
                        فصل Method عن المسار تلقائياً
                      </button>
                    )}
                </div>
                <div className="mt-1 break-all font-mono" dir="ltr">
                  {maqamUrlCheck.ok ? `GET ${maqamUrlCheck.url}` : maqamUrlCheck.error}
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
                {testingService === 'maqam'
                  ? 'جارٍ تشخيص المقام (قراءة فقط)...'
                  : 'اختبار اتصال المقام بشكل مستقل (GET فقط)'}
              </button>
            </div>
          </section>
        </div>

        <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white px-6 py-4 sm:flex-row sm:items-center">
          <div className="text-xs text-slate-600">
            يُمنع إدخال <span className="font-mono">GET/POST/PATCH</span> أو مسافات داخل <span className="font-mono">Path</span>، ويتم دمج الروابط عبر <span className="font-mono">URL</span> و<span className="font-mono">URLSearchParams</span> مع منع تكرار <span className="font-mono">/api</span>.
          </div>
          <button
            type="submit"
            disabled={saving || !maqamUrlCheck.ok || !rgReadUrlCheck.ok}
            className="shrink-0 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات المنصتين'}
          </button>
        </div>
      </form>

      {/* Local Token Isolation & Server-Only Auth Policy Cards */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <KeyRound className="h-4 w-4 text-teal-700" aria-hidden="true" />
            فحص المصادقة دون كشف Tokens أو Cookies ودون افتراض Bearer
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            لا يُرسل المتصفح أي Token أو Cookie إلى خادم Vercel مطلقاً، ولا نفترض أن المصادقة <span className="font-mono">Bearer</span> قبل التحقق من آليتها الفعلية (<span className="font-mono">Bearer / Token / X-API-Key / Cookie</span>). تُحفظ التوكنات محلياً في إضافة Chrome أو عبر متغيرات خادم سرية فقط مع إخفاء جميع قيمها من السجلات.
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
            التمييز الدقيق للأخطاء وTimeout/Retry المحدود
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            يفرّق محرك التشخيص بين أخطاء تركيب الرابط (<span className="font-mono">400/404</span>)، وأخطاء المصادقة بما فيها <span className="font-mono">HTTP 500 Access Denied</span>، والأخطاء المؤقتة (<span className="font-mono">502/503/504</span>) التي يُعاد طلبها بحد أقصى مرتين مع مهلة زمنية <span className="font-mono">9s</span> دون تعديل المخزون.
          </p>
        </div>
      </section>
    </div>
  );
}

function ConnectionDiagnosticBox({ result }: { result: PlatformTestOutcome }) {
  const queryString = Object.entries(result.queryParams || {})
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  return (
    <div
      role="status"
      data-testid={`connection-test-result-${result.service}`}
      className={`rounded-md border p-3.5 text-xs leading-relaxed ${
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
        <div className="min-w-0 flex-1 space-y-2">
          <div className="font-bold">
            {result.ok
              ? 'نجح الاتصال الفعلي وقراءة البيانات (قراءة فقط)'
              : 'تقرير التشخيص الآمن — لم يُثبت الاتصال المصادَق بعد'}
          </div>

          {/* Full 7-Field Structured Diagnostic Table */}
          <dl className="grid grid-cols-1 gap-1.5 rounded border border-black/10 bg-white/80 p-2.5 text-[11px] sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-slate-500">Base URL</dt>
              <dd className="break-all font-mono text-slate-900" dir="ltr">
                {result.baseUrl || '—'}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-500">Method &amp; HTTP Status</dt>
              <dd className="font-mono text-slate-900" dir="ltr">
                {result.method} · HTTP {result.httpStatus || 'NETWORK'} ({result.contentType || '—'})
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-semibold text-slate-500">Path &amp; Query</dt>
              <dd className="break-all font-mono text-slate-900" dir="ltr">
                {result.path || '/'}
                {queryString ? `?${queryString}` : ''}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-500">تصنيف النتيجة</dt>
              <dd className="font-semibold text-slate-900">
                {ERROR_CATEGORY_LABELS[result.errorCategory] || result.errorCategory}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-500">حالة المصادقة (Auth Status)</dt>
              <dd className="font-semibold text-slate-900">
                {AUTH_STATUS_LABELS[result.authenticationStatus] || result.authenticationStatus}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-semibold text-slate-500">حالة الصفحات (Pagination Status)</dt>
              <dd className="text-slate-900">
                الصفحات المقروءة: <strong className="font-mono">{result.paginationStatus?.pagesRead ?? 0}</strong> ·
                السجلات المسترجعة: <strong className="font-mono">{result.paginationStatus?.recordsFetched ?? 0}</strong> ·{' '}
                {result.paginationStatus?.note}
              </dd>
            </div>
            {result.sanitizedBodySnippet && (
              <div className="sm:col-span-2">
                <dt className="font-semibold text-slate-500">Response Body (منقّى من الأسرار)</dt>
                <dd className="break-all font-mono text-slate-800" dir="ltr">
                  {result.sanitizedBodySnippet}
                </dd>
              </div>
            )}
          </dl>

          <div className="text-xs">
            <strong>التفصيل:</strong> {result.ok ? result.message : result.responseError || result.error}
          </div>
          <div className="text-[11px] opacity-85">
            <strong>المصادقة:</strong> {result.authenticationDetail}
          </div>
          <div className="text-[11px] opacity-75">
            المحاولات: {result.attemptsMade} · المهلة: {result.timeoutMs}ms · حالة المخزون: لم يتم تعديل أي بيانات (Read-Only) · جميع التوكنات وCookies محجوبة.
          </div>
        </div>
      </div>
    </div>
  );
}

'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  KeyRound,
  Layers,
  Loader2,
  Play,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  DiscoveryWorkflowRun,
  LanguageCode,
  PlatformId,
} from '@/core/types';
import type { CloudUserSettings, CloudWorkspaceSnapshot } from '@/lib/serverStore';

interface IntegrationCenterViewProps {
  workspace: CloudWorkspaceSnapshot;
  lang: LanguageCode;
  isDiscovering: boolean;
  onRunZeroConfigDiscovery: (payload: {
    service: PlatformId;
    baseUrl?: string;
    readPath?: string;
    branchesPath?: string;
    openApiPath?: string;
    pageSize?: number;
    authScheme?: string;
    token?: string;
    cookie?: string;
    customHeaderName?: string;
    rgUpdatePath?: string;
    rgUpdateMethod?: 'PATCH' | 'PUT' | 'POST';
    rgUpdatePayloadTemplate?: string;
    rgDocsConfirmed?: boolean;
  }) => Promise<{ ok: boolean; run?: DiscoveryWorkflowRun; error?: string }>;
  onSaveSettings: (updates: Partial<CloudUserSettings>) => Promise<void>;
}

const AUTH_OPTIONS = [
  { value: 'bearer', labelAr: 'Bearer Token (Authorization: Bearer ...)', labelEn: 'Bearer Token' },
  { value: 'basic', labelAr: 'Basic Auth (username:password)', labelEn: 'Basic Auth' },
  { value: 'x-api-key', labelAr: 'API Key (X-API-Key)', labelEn: 'Official API Key (X-API-Key)' },
  { value: 'custom', labelAr: 'ترويسة مخصصة (Custom Auth Header)', labelEn: 'Custom Header' },
  { value: 'cookie', labelAr: 'جلسة متصفح (Session Cookie)', labelEn: 'Session Cookie' },
  { value: 'oauth', labelAr: 'OAuth 2.0 Access Token', labelEn: 'OAuth 2.0 Token' },
  { value: 'token', labelAr: 'Token Header (Authorization: Token ...)', labelEn: 'Token Header' },
  { value: 'unverified', labelAr: 'غير مؤكد بعد (لا تفترض Bearer)', labelEn: 'Unverified (Do not assume Bearer)' },
];

export function IntegrationCenterView({
  workspace,
  lang,
  isDiscovering,
  onRunZeroConfigDiscovery,
  onSaveSettings,
}: IntegrationCenterViewProps) {
  const isEn = lang === 'en';
  const [mode, setMode] = useState<'wizard' | 'settings'>('wizard');

  // 5-Step Integration Wizard State
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformId>('maqam');
  const [wizBaseUrl, setWizBaseUrl] = useState(workspace.settings.maqamBaseUrl);
  const [wizReadPath, setWizReadPath] = useState(workspace.settings.maqamEndpointPath);
  const [wizBranchesPath, setWizBranchesPath] = useState(workspace.settings.maqamBranchesPath || '');
  const [wizOpenApiPath, setWizOpenApiPath] = useState(workspace.settings.maqamOpenApiPath || '');
  const [wizPageSize, setWizPageSize] = useState(workspace.settings.maqamPageSize || 50);
  const [wizAuthScheme, setWizAuthScheme] = useState<string>(workspace.authStatus.maqam.authScheme);
  const [wizToken, setWizToken] = useState('');
  const [wizCookie, setWizCookie] = useState('');
  const [wizCustomHeader, setWizCustomHeader] = useState(
    workspace.authStatus.maqam.customHeaderName || ''
  );
  const [wizRunResult, setWizRunResult] = useState<DiscoveryWorkflowRun | null>(null);
  const [wizError, setWizError] = useState<string | null>(null);

  // Separated Platform Settings Form State
  const [mqBase, setMqBase] = useState(workspace.settings.maqamBaseUrl);
  const [mqRead, setMqRead] = useState(workspace.settings.maqamEndpointPath);
  const [mqBranches, setMqBranches] = useState(workspace.settings.maqamBranchesPath || '');
  const [mqOpenApi, setMqOpenApi] = useState(workspace.settings.maqamOpenApiPath || '');
  const [mqPageSize, setMqPageSize] = useState(workspace.settings.maqamPageSize || 50);

  const [rgBase, setRgBase] = useState(workspace.settings.rgBaseUrl);
  const [rgRead, setRgRead] = useState(workspace.settings.rgReadPath);
  const [rgBranches, setRgBranches] = useState(workspace.settings.rgBranchesPath || '');
  const [rgOpenApi, setRgOpenApi] = useState(workspace.settings.rgOpenApiPath || '');
  const [rgPageSize, setRgPageSize] = useState(workspace.settings.rgPageSize || 20);
  const [rgUpdatePath, setRgUpdatePath] = useState(
    workspace.settings.rgUpdatePath || '/company-car-branches/{id}/edit-stock'
  );
  const [rgUpdateMethod, setRgUpdateMethod] = useState<'PATCH' | 'PUT' | 'POST'>(
    workspace.settings.rgUpdateMethod || 'PATCH'
  );
  const [rgPayloadTemplate, setRgPayloadTemplate] = useState(
    workspace.settings.rgUpdatePayloadTemplate || '{"newStock": {{newStock}}}'
  );
  const [rgDocsConfirmed, setRgDocsConfirmed] = useState(workspace.settings.rgDocsConfirmed);
  const [savingSettings, setSavingSettings] = useState(false);

  const switchWizardPlatform = (svc: PlatformId) => {
    setSelectedPlatform(svc);
    setWizRunResult(null);
    setWizError(null);
    if (svc === 'maqam') {
      setWizBaseUrl(workspace.settings.maqamBaseUrl);
      setWizReadPath(workspace.settings.maqamEndpointPath);
      setWizBranchesPath(workspace.settings.maqamBranchesPath || '');
      setWizOpenApiPath(workspace.settings.maqamOpenApiPath || '');
      setWizPageSize(workspace.settings.maqamPageSize || 50);
      setWizAuthScheme(workspace.authStatus.maqam.authScheme);
      setWizCustomHeader(workspace.authStatus.maqam.customHeaderName || '');
    } else {
      setWizBaseUrl(workspace.settings.rgBaseUrl);
      setWizReadPath(workspace.settings.rgReadPath);
      setWizBranchesPath(workspace.settings.rgBranchesPath || '');
      setWizOpenApiPath(workspace.settings.rgOpenApiPath || '');
      setWizPageSize(workspace.settings.rgPageSize || 20);
      setWizAuthScheme(workspace.authStatus.rentalgate.authScheme);
      setWizCustomHeader(workspace.authStatus.rentalgate.customHeaderName || '');
    }
  };

  const executeWizardDiscovery = async () => {
    setWizError(null);
    const res = await onRunZeroConfigDiscovery({
      service: selectedPlatform,
      baseUrl: wizBaseUrl,
      readPath: wizReadPath,
      branchesPath: wizBranchesPath,
      openApiPath: wizOpenApiPath,
      pageSize: wizPageSize,
      authScheme: wizAuthScheme,
      token: wizToken.trim() ? wizToken.trim() : undefined,
      cookie: wizCookie.trim() ? wizCookie.trim() : undefined,
      customHeaderName: wizCustomHeader.trim() || undefined,
    });
    // Clear raw secrets from browser memory immediately after sending to encrypted server vault
    setWizToken('');
    setWizCookie('');
    if (res.run) {
      setWizRunResult(res.run);
      setWizardStep(5);
    } else if (res.error) {
      setWizError(res.error);
    }
  };

  const handleSaveSeparatedSettings = async () => {
    setSavingSettings(true);
    try {
      await onSaveSettings({
        maqamBaseUrl: mqBase,
        maqamEndpointPath: mqRead,
        maqamBranchesPath: mqBranches,
        maqamOpenApiPath: mqOpenApi,
        maqamPageSize: mqPageSize,
        rgBaseUrl: rgBase,
        rgReadPath: rgRead,
        rgBranchesPath: rgBranches,
        rgOpenApiPath: rgOpenApi,
        rgPageSize: rgPageSize,
        rgUpdatePath,
        rgUpdateMethod,
        rgUpdatePayloadTemplate: rgPayloadTemplate,
        rgDocsConfirmed,
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const WIZARD_STEPS = [
    { num: 1 as const, label: isEn ? '1. Platform' : '1. اختيار المنصة' },
    { num: 2 as const, label: isEn ? '2. Base URL' : '2. رابط API' },
    { num: 3 as const, label: isEn ? '3. Credentials' : '3. بيانات المصادقة' },
    { num: 4 as const, label: isEn ? '4. Test & Discover' : '4. الاختبار والاكتشاف' },
    { num: 5 as const, label: isEn ? '5. Auto Pull' : '5. السحب التلقائي' },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Mode Switch */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="text-xs font-medium text-teal-700">
              {isEn
                ? 'Zero-Config Integration Center · AES-256-GCM Encrypted Vault'
                : 'مركز التكامل التلقائي (Zero-Config) · تشفير AES-256-GCM على الخادم'}
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              {isEn
                ? 'Configure each platform once — automatic discovery & import takes over'
                : 'أعد الاتصال والمصادقة لكل منصة مرة واحدة، وسيتولى النظام الاكتشاف والسحب تلقائياً'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              {isEn
                ? 'Credentials are encrypted on the server and never exposed to the browser or stored in plaintext. No manual Import buttons or repeated Vercel env edits required.'
                : 'تُشفّر التوكنات على الخادم فوراً ولا تُعرض للمتصفح أو تُخزّن كنص خام. بمجرد نجاح المصادقة يكتشف النظام المسارات ويسحب جميع صفحات الفروع والسيارات تلقائياً.'}
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode('wizard')}
              className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                mode === 'wizard'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? '5-Step Wizard' : 'معالج الربط (5 خطوات)'}
            </button>
            <button
              type="button"
              onClick={() => setMode('settings')}
              className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                mode === 'settings'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? 'Platform Settings' : 'إعدادات المنصتين المنفصلة'}
            </button>
          </div>
        </div>

        {/* Vault & Platform Quick Metadata */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span>
            {isEn ? 'Encryption:' : 'التشفير:'}{' '}
            <strong className="font-mono text-slate-800">{workspace.encryptionVault.algorithm}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {isEn ? 'Master Key:' : 'المفتاح الرئيسي:'}{' '}
            <strong className="text-slate-800">
              {workspace.encryptionVault.configuredInEnv
                ? isEn
                  ? 'CREDENTIALS_ENCRYPTION_KEY (Env)'
                  : 'مضبوط في متغيرات البيئة'
                : isEn
                  ? 'Ephemeral Server Key (Preview)'
                  : 'مفتاح ذاكرة خادم مؤقت (أضف CREDENTIALS_ENCRYPTION_KEY للإنتاج)'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Al Maqam:{' '}
            <strong className="text-slate-800">
              {workspace.authStatus.maqam.configured ? workspace.authStatus.maqam.authScheme : isEn ? 'Not configured' : 'غير مهيأ'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Rental Gate:{' '}
            <strong className="text-slate-800">
              {workspace.authStatus.rentalgate.configured
                ? workspace.authStatus.rentalgate.authScheme
                : isEn
                  ? 'Not configured'
                  : 'غير مهيأ'}
            </strong>
          </span>
        </div>
      </section>

      {mode === 'wizard' ? (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          {/* 5-Step Progress Navigation */}
          <div className="grid grid-cols-2 gap-2 border-b border-slate-100 pb-5 sm:grid-cols-5">
            {WIZARD_STEPS.map((st) => {
              const active = wizardStep === st.num;
              const completed = wizardStep > st.num;
              return (
                <button
                  key={st.num}
                  type="button"
                  onClick={() => setWizardStep(st.num)}
                  className={`rounded-lg border px-3 py-2.5 text-right text-xs font-semibold transition-colors ${
                    active
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : completed
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>

          <div className="mt-6">
            {/* Step 1: Choose Platform */}
            {wizardStep === 1 && (
              <div className="space-y-4">
                <h3 className="text-base font-bold text-slate-900">
                  {isEn ? 'Step 1: Select Target Platform' : 'الخطوة 1: اختر المنصة التي تريد ربطها'}
                </h3>
                <div className="grid gap-4 md:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => switchWizardPlatform('maqam')}
                    className={`rounded-xl border p-5 text-right transition-colors ${
                      selectedPlatform === 'maqam'
                        ? 'border-teal-700 bg-teal-50/50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold text-teal-700">SOURCE PLATFORM</div>
                    <div className="mt-1 text-base font-bold text-slate-900">نظام المقام (Al Maqam)</div>
                    <div className="mt-1 font-mono text-xs text-slate-500" dir="ltr">
                      https://elmakam.net/api
                    </div>
                    <div className="mt-2 text-xs text-slate-600">
                      مصدر أعداد السيارات المتاحة والفروع والأسطول.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => switchWizardPlatform('rentalgate')}
                    className={`rounded-xl border p-5 text-right transition-colors ${
                      selectedPlatform === 'rentalgate'
                        ? 'border-teal-700 bg-teal-50/50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-700">TARGET PLATFORM</div>
                    <div className="mt-1 text-base font-bold text-slate-900">نظام Rental Gate</div>
                    <div className="mt-1 font-mono text-xs text-slate-500" dir="ltr">
                      https://api.rentalgate.net/api
                    </div>
                    <div className="mt-2 text-xs text-slate-600">
                      المنصة الهدف لقراءة المخزون ومقارنته وتحديثه بعد موافقتك.
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Step 2: Base URL & Read/OpenAPI paths */}
            {wizardStep === 2 && (
              <div className="space-y-4">
                <h3 className="text-base font-bold text-slate-900">
                  {isEn
                    ? `Step 2: API Base URL & Discovery Hints (${selectedPlatform === 'maqam' ? 'Al Maqam' : 'Rental Gate'})`
                    : `الخطوة 2: رابط API وإعدادات القراءة (${selectedPlatform === 'maqam' ? 'المقام' : 'Rental Gate'})`}
                </h3>
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      API Base URL (HTTPS)
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      value={wizBaseUrl}
                      onChange={(e) => setWizBaseUrl(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {isEn ? 'Primary Read Path (GET)' : 'مسار القراءة الأساسي (GET)'}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={wizReadPath}
                      onChange={(e) => setWizReadPath(e.target.value)}
                      placeholder="/cars/search"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {isEn ? 'Branches Endpoint (Optional — Auto-discovered)' : 'مسار الفروع (اختياري — يُكتشف تلقائياً)'}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={wizBranchesPath}
                      onChange={(e) => setWizBranchesPath(e.target.value)}
                      placeholder="/branches"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        OpenAPI Spec (اختياري)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={wizOpenApiPath}
                        onChange={(e) => setWizOpenApiPath(e.target.value)}
                        placeholder="/v3/api-docs"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Page Size
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={200}
                        value={wizPageSize}
                        onChange={(e) => setWizPageSize(Number(e.target.value) || 20)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Official Auth Credentials */}
            {wizardStep === 3 && (
              <div className="space-y-4">
                <h3 className="text-base font-bold text-slate-900">
                  {isEn
                    ? 'Step 3: Official Authentication Credentials (Encrypted at Rest)'
                    : 'الخطوة 3: إدخال بيانات المصادقة الرسمية (تُشفَّر فوراً على الخادم)'}
                </h3>
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {isEn ? 'Authentication Method' : 'آلية المصادقة الرسمية (Authentication Method)'}
                    </label>
                    <select
                      value={wizAuthScheme}
                      onChange={(e) => setWizAuthScheme(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    >
                      {AUTH_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {isEn ? opt.labelEn : opt.labelAr}
                        </option>
                      ))}
                    </select>
                  </div>

                  {wizAuthScheme === 'custom' && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Custom Auth Header Name
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={wizCustomHeader}
                        onChange={(e) => setWizCustomHeader(e.target.value)}
                        placeholder="X-Auth-Token"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {isEn ? 'API Token / Basic Credentials (Write-Only)' : 'التوكن الرسمي (API Token — يُحفظ مشفراً فقط)'}
                    </label>
                    <input
                      type="password"
                      dir="ltr"
                      autoComplete="off"
                      value={wizToken}
                      onChange={(e) => setWizToken(e.target.value)}
                      placeholder="أدخل التوكن بدون كلمة Bearer"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {isEn ? 'Session Cookie (Optional)' : 'Session Cookie (اختياري عند الحاجة)'}
                    </label>
                    <input
                      type="password"
                      dir="ltr"
                      autoComplete="off"
                      value={wizCookie}
                      onChange={(e) => setWizCookie(e.target.value)}
                      placeholder="JSESSIONID=..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  <span>
                    يُمسح التوكن من المتصفح فوراً بعد إرساله، ويُشفّر بـ AES-256-GCM على الخادم ولا يُسجَّل في Logs أبداً.
                  </span>
                </div>
              </div>
            )}

            {/* Step 4: Test Connection & Auto-Discover */}
            {wizardStep === 4 && (
              <div className="space-y-4">
                <h3 className="text-base font-bold text-slate-900">
                  {isEn
                    ? 'Step 4: Save, Test Connection & Launch Automatic Discovery'
                    : 'الخطوة 4: حفظ الإعدادات واختبار الاتصال وتشغيل الاكتشاف والسحب التلقائي'}
                </h3>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      المنصة: <strong>{selectedPlatform === 'maqam' ? 'Al Maqam (المصدر)' : 'Rental Gate (الهدف)'}</strong>
                    </div>
                    <div dir="ltr" className="font-mono">
                      Base URL: {wizBaseUrl}
                    </div>
                    <div dir="ltr" className="font-mono">
                      Read Path: GET {wizReadPath}
                    </div>
                    <div>
                      آلية المصادقة: <strong className="font-mono">{wizAuthScheme}</strong>
                    </div>
                  </div>
                </div>

                {wizError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                    {wizError}
                  </div>
                )}

                <button
                  type="button"
                  disabled={isDiscovering}
                  onClick={() => void executeWizardDiscovery()}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {isDiscovering ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  <span>
                    {isDiscovering
                      ? isEn
                        ? 'Testing & Discovering...'
                        : 'جارٍ الحفظ واختبار الاتصال واكتشاف الفروع والسيارات...'
                      : isEn
                        ? 'Save Encrypted, Test & Auto-Import All Data'
                        : 'حفظ مشفّر واختبار الاتصال وبدء السحب التلقائي الآن'}
                  </span>
                </button>
              </div>
            )}

            {/* Step 5: Automatic Pull Results */}
            {wizardStep === 5 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    {isEn ? 'Step 5: Automatic Discovery & Import Report' : 'الخطوة 5: نتيجة دورة الاكتشاف والسحب التلقائي (10 خطوات)'}
                  </h3>
                  {wizRunResult && (
                    <span
                      className={`text-xs font-bold ${
                        wizRunResult.overallStatus === 'completed'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {wizRunResult.overallStatus === 'completed'
                        ? `مكتمل: ${wizRunResult.branchesImported} فرع · ${wizRunResult.carsImported} سيارة · ${wizRunResult.pagesRetrieved} صفحة`
                        : wizRunResult.overallStatus === 'auth_required'
                          ? 'المصادقة مطلوبة — تم الحفاظ على البيانات السابقة دون حذف'
                          : 'اكتمل جزئياً أو تعذر الوصول — لم تُحذف أي بيانات'}
                    </span>
                  )}
                </div>

                {!wizRunResult ? (
                  <p className="text-sm text-slate-500">
                    اضغط «السابق» لتشغيل الاختبار والاكتشاف التلقائي من الخطوة 4.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {wizRunResult.missingRequirements.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                        <div className="font-bold">المتطلبات الناقصة أو التنبيهات:</div>
                        <ul className="mt-1 list-disc space-y-1 pr-4">
                          {wizRunResult.missingRequirements.map((req, idx) => (
                            <li key={idx}>{req}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {wizRunResult.steps.map((s) => (
                        <div key={s.key} className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs">
                          <div className="flex items-start gap-2.5">
                            {s.status === 'completed' ? (
                              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            ) : s.status === 'failed' ? (
                              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                            ) : (
                              <Compass className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                            )}
                            <div>
                              <div className="font-semibold text-slate-900">
                                {s.stepNumber}. {isEn ? s.titleEn : s.titleAr}
                              </div>
                              <div className="mt-0.5 text-slate-600">{s.detail}</div>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-slate-500">
                            {s.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Wizard Footer Controls */}
          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={wizardStep === 1}
              onClick={() => setWizardStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4 | 5) : s))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
              <span>{isEn ? 'Previous' : 'السابق'}</span>
            </button>
            {wizardStep < 4 && (
              <button
                type="button"
                onClick={() => setWizardStep((s) => (s < 5 ? ((s + 1) as 1 | 2 | 3 | 4 | 5) : s))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <span>{isEn ? 'Next' : 'التالي'}</span>
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
          </div>
        </section>
      ) : (
        /* Separated Platform Settings (Al Maqam vs Rental Gate) */
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Al Maqam Settings */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="text-xs font-semibold text-teal-700">SOURCE PLATFORM</div>
                <h3 className="text-base font-bold text-slate-900">إعدادات نظام المقام (Al Maqam)</h3>
              </div>
              <Layers className="h-5 w-5 text-slate-400" />
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">API Base URL</label>
                <input
                  type="url"
                  dir="ltr"
                  value={mqBase}
                  onChange={(e) => setMqBase(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Read Endpoint (GET)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={mqRead}
                  onChange={(e) => setMqRead(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Branches Path (اختياري)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={mqBranches}
                    onChange={(e) => setMqBranches(e.target.value)}
                    placeholder="/branches"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Pagination Size</label>
                  <input
                    type="number"
                    min={10}
                    max={200}
                    value={mqPageSize}
                    onChange={(e) => setMqPageSize(Number(e.target.value) || 50)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">OpenAPI Spec Path (اختياري)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={mqOpenApi}
                  onChange={(e) => setMqOpenApi(e.target.value)}
                  placeholder="/v3/api-docs"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
            </div>
          </section>

          {/* Rental Gate Settings */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="text-xs font-semibold text-slate-600">TARGET PLATFORM</div>
                <h3 className="text-base font-bold text-slate-900">إعدادات نظام Rental Gate</h3>
              </div>
              <KeyRound className="h-5 w-5 text-slate-400" />
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">API Base URL</label>
                <input
                  type="url"
                  dir="ltr"
                  value={rgBase}
                  onChange={(e) => setRgBase(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Read Endpoint (GET)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={rgRead}
                    onChange={(e) => setRgRead(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Pagination Size</label>
                  <input
                    type="number"
                    min={10}
                    max={200}
                    value={rgPageSize}
                    onChange={(e) => setRgPageSize(Number(e.target.value) || 20)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums text-slate-900"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="mb-1 block font-semibold text-slate-700">
                    Update Endpoint (المرصود أولياً)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={rgUpdatePath}
                    onChange={(e) => setRgUpdatePath(e.target.value)}
                    placeholder="/company-car-branches/{id}/edit-stock"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Update Method</label>
                  <select
                    value={rgUpdateMethod}
                    onChange={(e) => setRgUpdateMethod(e.target.value as 'PATCH' | 'PUT' | 'POST')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                  >
                    <option value="PATCH">PATCH</option>
                    <option value="PUT">PUT</option>
                    <option value="POST">POST</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Request Payload Template</label>
                <input
                  type="text"
                  dir="ltr"
                  value={rgPayloadTemplate}
                  onChange={(e) => setRgPayloadTemplate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Branches Path (اختياري)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={rgBranches}
                    onChange={(e) => setRgBranches(e.target.value)}
                    placeholder="/branches"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">OpenAPI Spec (اختياري)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={rgOpenApi}
                    onChange={(e) => setRgOpenApi(e.target.value)}
                    placeholder="/v3/api-docs"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 pt-1 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={rgDocsConfirmed}
                  onChange={(e) => setRgDocsConfirmed(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>أؤكد التحقق من عقد API التعديل الحالي (Method + Path + Payload) قبل السماح بأي كتابة خارجية</span>
              </label>
            </div>
          </section>

          <div className="lg:col-span-2 flex justify-end">
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveSeparatedSettings()}
              className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {savingSettings ? 'جارٍ الحفظ...' : 'حفظ إعدادات المنصتين والتحقق من الروابط'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

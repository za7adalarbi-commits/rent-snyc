'use client';

import { useState } from 'react';
import { KeyRound, Lock, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import type { LanguageCode, PlatformAuthStatusSnapshot, PlatformId } from '@/core/types';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';

interface CredentialsManagerViewProps {
  workspace: CloudWorkspaceSnapshot;
  lang: LanguageCode;
  onUpdatePlatformAuth: (payload: {
    service: PlatformId;
    authScheme: string;
    token?: string;
    cookie?: string;
    customHeaderName?: string;
    clearSecrets?: boolean;
    runTest?: boolean;
  }) => Promise<{ ok: boolean; error?: string; status?: PlatformAuthStatusSnapshot }>;
}

const SCHEMES = [
  { value: 'bearer', label: 'Bearer Token' },
  { value: 'basic', label: 'Basic Auth (user:pass)' },
  { value: 'x-api-key', label: 'Official API Key (X-API-Key)' },
  { value: 'custom', label: 'Custom Header' },
  { value: 'cookie', label: 'Session Cookie' },
  { value: 'oauth', label: 'OAuth 2.0 Token' },
  { value: 'token', label: 'Token Header' },
  { value: 'unverified', label: 'Unverified (لا تفترض Bearer)' },
];

export function CredentialsManagerView({
  workspace,
  lang,
  onUpdatePlatformAuth,
}: CredentialsManagerViewProps) {
  const isEn = lang === 'en';
  const [busy, setBusy] = useState<PlatformId | null>(null);
  const [feedback, setFeedback] = useState<Record<PlatformId, string | null>>({
    maqam: null,
    rentalgate: null,
  });

  const [forms, setForms] = useState<
    Record<PlatformId, { scheme: string; token: string; cookie: string; header: string }>
  >({
    maqam: {
      scheme: workspace.authStatus.maqam.authScheme,
      token: '',
      cookie: '',
      header: workspace.authStatus.maqam.customHeaderName || '',
    },
    rentalgate: {
      scheme: workspace.authStatus.rentalgate.authScheme,
      token: '',
      cookie: '',
      header: workspace.authStatus.rentalgate.customHeaderName || '',
    },
  });

  const handleSave = async (service: PlatformId, runTest: boolean) => {
    setBusy(service);
    setFeedback((prev) => ({ ...prev, [service]: null }));
    try {
      const f = forms[service];
      const res = await onUpdatePlatformAuth({
        service,
        authScheme: f.scheme,
        token: f.token.trim() ? f.token.trim() : undefined,
        cookie: f.cookie.trim() ? f.cookie.trim() : undefined,
        customHeaderName: f.header.trim() || undefined,
        runTest,
      });
      setForms((prev) => ({ ...prev, [service]: { ...prev[service], token: '', cookie: '' } }));
      setFeedback((prev) => ({
        ...prev,
        [service]: res.ok
          ? runTest
            ? 'تم الحفظ المشفّر وتنفيذ اختبار الاتصال من الخادم بنجاح.'
            : 'تم تشفير وحفظ بيانات المصادقة على الخادم بنجاح.'
          : res.error || 'تعذر حفظ أو اختبار المصادقة.',
      }));
    } finally {
      setBusy(null);
    }
  };

  const handleClear = async (service: PlatformId) => {
    setBusy(service);
    try {
      await onUpdatePlatformAuth({ service, authScheme: 'unverified', clearSecrets: true });
      setFeedback((prev) => ({ ...prev, [service]: 'تم مسح الأسرار المشفرة لهذه المنصة.' }));
    } finally {
      setBusy(null);
    }
  };

  const renderCard = (service: PlatformId) => {
    const status = workspace.authStatus[service];
    const f = forms[service];
    const isBusy = busy === service;
    return (
      <section key={service} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="text-xs font-medium text-slate-500">
              {service === 'maqam' ? 'SOURCE PLATFORM' : 'TARGET PLATFORM'} ·{' '}
              {status.encryptedAtRest ? 'AES-256-GCM Encrypted' : status.credentialSource}
            </div>
            <h3 className="mt-0.5 text-base font-bold text-slate-900">{status.label}</h3>
            <div className="mt-0.5 font-mono text-xs text-slate-500" dir="ltr">
              {status.baseUrl}
            </div>
          </div>
          <span
            className={`text-xs font-bold ${
              status.lastAuthStatus === 'connected'
                ? 'text-emerald-700'
                : status.tokenExpiredAlert
                  ? 'text-red-700'
                  : 'text-slate-500'
            }`}
          >
            {status.lastAuthStatus === 'connected'
              ? isEn
                ? 'Connected'
                : 'متصل ومؤكد'
              : status.tokenExpiredAlert
                ? `HTTP ${status.lastHttpStatus ?? '401/403'}`
                : isEn
                  ? 'Not Configured'
                  : 'غير مهيأ'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          <span>
            التوكن المحفوظ: <strong className="font-mono text-slate-900">{status.tokenHintMasked}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Session Cookie: <strong>{status.hasSessionCookie ? 'مشفّر ومحفوظ' : 'غير مضاف'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            الآلية: <strong className="font-mono">{status.authScheme}</strong>
          </span>
        </div>

        {status.formatWarning && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {status.formatWarning}
          </div>
        )}
        {status.lastError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            {status.lastError}
          </div>
        )}

        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              {isEn ? 'Auth Scheme' : 'طريقة المصادقة'}
            </label>
            <select
              value={f.scheme}
              onChange={(e) =>
                setForms((prev) => ({ ...prev, [service]: { ...prev[service], scheme: e.target.value } }))
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            >
              {SCHEMES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          {f.scheme === 'custom' && (
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Custom Header Name</label>
              <input
                type="text"
                dir="ltr"
                value={f.header}
                onChange={(e) =>
                  setForms((prev) => ({ ...prev, [service]: { ...prev[service], header: e.target.value } }))
                }
                placeholder="X-Auth-Token"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              {isEn ? 'New API Token / Key / Basic Auth (Write-Only)' : 'إدخال أو تدوير التوكن (يُشفَّر ولا يُعرض أبداً)'}
            </label>
            <input
              type="password"
              dir="ltr"
              autoComplete="off"
              value={f.token}
              onChange={(e) =>
                setForms((prev) => ({ ...prev, [service]: { ...prev[service], token: e.target.value } }))
              }
              placeholder="اتركه فارغاً للإبقاء على التوكن المشفر الحالي"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">Session Cookie (اختياري)</label>
            <input
              type="password"
              dir="ltr"
              autoComplete="off"
              value={f.cookie}
              onChange={(e) =>
                setForms((prev) => ({ ...prev, [service]: { ...prev[service], cookie: e.target.value } }))
              }
              placeholder="JSESSIONID=..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
            />
          </div>
        </div>

        {feedback[service] && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800">
            {feedback[service]}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleSave(service, true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Save Encrypted & Test' : 'حفظ مشفّر واختبار فوري'}</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleSave(service, false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>{isEn ? 'Save Only' : 'حفظ فقط'}</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleClear(service)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{isEn ? 'Revoke' : 'مسح'}</span>
          </button>
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" />
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {isEn ? 'Encrypted Credentials Manager (AES-256-GCM)' : 'خزنة إدارة بيانات الاعتماد المشفّرة (Credentials Manager)'}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              تُشفَّر جميع التوكنات وجلسات العمل على الخادم باستخدام <span className="font-mono">AES-256-GCM</span> قبل حفظها في جدول <span className="font-mono">platform_credentials_encrypted</span> في Supabase (مع RLS). لا يستطيع خادم Vercel قراءة تخزين إضافة Chrome تلقائياً؛ عند الحاجة لنقل الاعتماد للجدولة الخلفية، أدخله مرة واحدة هنا بصورة مصرح بها.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                تشفير أثناء التخزين: <strong className="font-mono text-slate-800">{workspace.encryptionVault.algorithm}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                مفتاح التشفير:{' '}
                <strong className="text-slate-800">
                  {workspace.encryptionVault.configuredInEnv
                    ? 'CREDENTIALS_ENCRYPTION_KEY (مفعّل)'
                    : 'ذاكرة مؤقتة (أضف CREDENTIALS_ENCRYPTION_KEY في Vercel)'}
                </strong>
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {renderCard('maqam')}
        {renderCard('rentalgate')}
      </div>
    </div>
  );
}

'use client';

import { useState } from 'react';
import { KeyRound, ShieldCheck, AlertTriangle, Trash2, CheckCircle2, RefreshCw } from 'lucide-react';
import type { PlatformAuthStatusSnapshot, PlatformId } from '@/core/types';
import { formatArDateTime } from '@/core/format';

interface AuthManagerViewProps {
  authStatus: Record<PlatformId, PlatformAuthStatusSnapshot>;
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

const AUTH_SCHEMES = [
  { value: 'unverified', label: 'غير محدد بعد (لا يُفترض Bearer تلقائياً)' },
  { value: 'bearer', label: 'Authorization: Bearer <TOKEN>' },
  { value: 'token', label: 'Authorization: Token <TOKEN>' },
  { value: 'x-api-key', label: 'X-API-Key: <TOKEN>' },
  { value: 'raw-authorization', label: 'Authorization: <RAW_VALUE>' },
  { value: 'cookie', label: 'Session Cookie (Cookie Header)' },
  { value: 'custom', label: 'ترويسة مخصصة (Custom Header)' },
];

export function AuthManagerView({ authStatus, onUpdatePlatformAuth }: AuthManagerViewProps) {
  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex items-start gap-3">
          <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              مدير المصادقة المستقل (Backend-Only Authentication Manager)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              لكل منصة نظام مصادقة مستقل تماماً يعمل من الخادم فقط (Server-Only). لا تُرسل التوكنات أو الـ Cookies إلى المتصفح ولا تُسجل في Logs ولا تُخزن في ملفات نصية.
            </p>
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-950">
              <strong>ملاحظة معمارية مهمة:</strong> توكنات إضافة Chrome المحلية غير متاحة تلقائياً لخادم Vercel عند إغلاق المتصفح. لتشغيل السحب الخلفي والجدولة كل 15 دقيقة على Vercel، اضبط متغيرات البيئة (
              <span className="font-mono" dir="ltr">MAQAM_API_TOKEN</span> /{' '}
              <span className="font-mono" dir="ltr">RENTALGATE_API_TOKEN</span>
              ) في إعدادات مشروع Vercel أو حدّثها مؤقتاً في ذاكرة الخادم من هنا للاختبار الفوري.
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PlatformAuthCard
          service="maqam"
          title="1. مصادقة نظام المقام (Al Maqam — Source)"
          envNames={[
            'MAQAM_API_TOKEN',
            'MAQAM_AUTH_SCHEME',
            'MAQAM_CUSTOM_AUTH_HEADER',
            'MAQAM_SESSION_COOKIE',
          ]}
          status={authStatus.maqam}
          onSave={onUpdatePlatformAuth}
        />

        <PlatformAuthCard
          service="rentalgate"
          title="2. مصادقة نظام Rental Gate (Target)"
          envNames={[
            'RENTALGATE_API_TOKEN',
            'RENTALGATE_AUTH_SCHEME',
            'RENTALGATE_CUSTOM_AUTH_HEADER',
            'RENTALGATE_SESSION_COOKIE',
          ]}
          status={authStatus.rentalgate}
          onSave={onUpdatePlatformAuth}
        />
      </div>
    </div>
  );
}

function PlatformAuthCard({
  service,
  title,
  envNames,
  status,
  onSave,
}: {
  service: PlatformId;
  title: string;
  envNames: string[];
  status: PlatformAuthStatusSnapshot;
  onSave: AuthManagerViewProps['onUpdatePlatformAuth'];
}) {
  const [authScheme, setAuthScheme] = useState<string>(status.authScheme || 'unverified');
  const [tokenInput, setTokenInput] = useState('');
  const [cookieInput, setCookieInput] = useState('');
  const [customHeaderName, setCustomHeaderName] = useState(status.customHeaderName || '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const handleSubmit = async (runTest: boolean) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onSave({
        service,
        authScheme,
        ...(tokenInput.trim() ? { token: tokenInput.trim() } : {}),
        ...(cookieInput.trim() ? { cookie: cookieInput.trim() } : {}),
        ...(authScheme === 'custom' ? { customHeaderName: customHeaderName.trim() } : {}),
        runTest,
      });
      // Immediately clear secret fields from React component state after sending to server
      setTokenInput('');
      setCookieInput('');
      if (res.ok) {
        const s = res.status;
        if (runTest) {
          setFeedback({
            tone: s?.lastAuthStatus === 'connected' ? 'ok' : 'err',
            text:
              s?.lastAuthStatus === 'connected'
                ? 'نجح اختبار المصادقة الفعلي من الخادم وتمت قراءة البيانات.'
                : s?.lastError || `استجاب الخادم برمز HTTP ${s?.lastHttpStatus ?? '—'} — تحقق من التوكن وآلية المصادقة.`,
          });
        } else {
          setFeedback({
            tone: 'ok',
            text: 'تم حفظ بيانات المصادقة في ذاكرة الخادم الآمنة فقط (لم تُعد للمتصفح).',
          });
        }
      } else {
        setFeedback({ tone: 'err', text: res.error || 'تعذر تنفيذ العملية.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await onSave({ service, authScheme: 'unverified', clearSecrets: true });
      setTokenInput('');
      setCookieInput('');
      setFeedback({ tone: 'ok', text: 'تم مسح بيانات الاعتماد المؤقتة من ذاكرة الخادم.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <div className="mt-1 font-mono text-xs text-slate-500" dir="ltr">
            {status.baseUrl}
          </div>
        </div>
        <span
          className={`text-xs font-bold whitespace-nowrap ${
            status.lastAuthStatus === 'connected'
              ? 'text-emerald-700'
              : status.tokenExpiredAlert
                ? 'text-red-700'
                : 'text-amber-700'
          }`}
        >
          {status.lastAuthStatus === 'connected'
            ? 'مصادقة مؤكدة'
            : status.tokenExpiredAlert
              ? 'مرفوض / منتهي الصلاحية'
              : status.configured
                ? 'مُهيأ بانتظار الاختبار'
                : 'غير مُهيأ بعد'}
        </span>
      </div>

      {/* Masked Server Status Metadata (ZERO raw secrets) */}
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
        <div>
          <span className="text-slate-500">مصدر الاعتماد:</span>{' '}
          <strong className="text-slate-900">
            {status.credentialSource === 'env'
              ? 'متغيرات بيئة الخادم (Env)'
              : status.credentialSource === 'runtime_memory'
                ? 'ذاكرة الخادم الآمنة'
                : 'غير مُدخل'}
          </strong>
        </div>
        <div>
          <span className="text-slate-500">التوكن (مُخفى):</span>{' '}
          <strong className="font-mono text-slate-900" dir="ltr">
            {status.tokenHintMasked}
          </strong>
        </div>
        <div>
          <span className="text-slate-500">Session Cookie:</span>{' '}
          <strong className="text-slate-900">
            {status.hasSessionCookie ? 'مُهيأ على الخادم' : 'غير مُدخل'}
          </strong>
        </div>
        <div>
          <span className="text-slate-500">آخر فحص HTTP:</span>{' '}
          <strong className="font-mono tabular-nums text-slate-900">
            {status.lastHttpStatus ? `HTTP ${status.lastHttpStatus}` : 'لم يُختبر بعد'}
          </strong>
        </div>
      </div>

      {/* Format / Expiry Warnings */}
      {!status.tokenFormatValid && status.formatWarning && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <div>
            <strong>تحذير صيغة التوكن (منع 401 Token is malformed):</strong> {status.formatWarning}
          </div>
        </div>
      )}

      {status.tokenExpiredAlert && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <div>
            <strong>تنبيه انتهاء أو رفض المصادقة:</strong>{' '}
            {status.lastError || `رفض الخادم الطلب برمز HTTP ${status.lastHttpStatus}.`} حدّث التوكن أو آلية المصادقة أدناه.
          </div>
        </div>
      )}

      {/* Write-Only Credential Form */}
      <div className="mt-4 space-y-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            آلية المصادقة الفعلية ({service === 'maqam' ? 'MAQAM_AUTH_SCHEME' : 'RENTALGATE_AUTH_SCHEME'})
          </label>
          <select
            value={authScheme}
            onChange={(e) => setAuthScheme(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            {AUTH_SCHEMES.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {authScheme === 'custom' && (
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              اسم الترويسة المخصصة (Custom Header Name)
            </label>
            <input
              type="text"
              dir="ltr"
              placeholder="X-Auth-Token"
              value={customHeaderName}
              onChange={(e) => setCustomHeaderName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700">
            تحديث API Token على الخادم (إدخال كتابة فقط — بدون كلمة Bearer المكررة)
          </label>
          <input
            type="password"
            dir="ltr"
            autoComplete="off"
            placeholder="أدخل التوكن الجديد لتحديثه في ذاكرة الخادم..."
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Session Cookie على الخادم (اختياري — فقط إذا كانت المنصة تتطلب جلسة Cookie)
          </label>
          <input
            type="password"
            dir="ltr"
            autoComplete="off"
            placeholder="JSESSIONID=... أو قيمة Cookie الفعلية"
            value={cookieInput}
            onChange={(e) => setCookieInput(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            حفظ واختبار المصادقة (GET فقط)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            حفظ الإعداد فقط
          </button>
          {status.credentialSource === 'runtime_memory' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleClear()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              مسح من الذاكرة
            </button>
          )}
        </div>

        {feedback && (
          <div
            className={`mt-2 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
              feedback.tone === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            {feedback.tone === 'ok' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      <div className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
        <div>
          متغيرات بيئة الإنتاج في Vercel:{' '}
          <span className="font-mono" dir="ltr">
            {envNames.join(' · ')}
          </span>
        </div>
        <div className="mt-1">
          آخر تحديث للفحص: {formatArDateTime(status.lastCheckedAt)} · لا يتم اختراع مسار Token Refresh غير موجود في المنصة.
        </div>
      </div>
    </section>
  );
}

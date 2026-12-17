'use client';

import { useState } from 'react';
import { ShieldCheck, Lock, Download } from 'lucide-react';
import type { AccountUser } from '@/lib/serverStore';

interface AuthGateProps {
  storageMode: 'supabase' | 'local';
  onAuthenticated: (user: AccountUser, sessionToken: string) => void;
}

export function AuthGate({ storageMode, onAuthenticated }: AuthGateProps) {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'تعذر إتمام العملية. يرجى التحقق من البيانات.');
        return;
      }
      if (json.requiresEmailConfirmation) {
        setInfo('تم إنشاء الحساب! يرجى تأكيد البريد الإلكتروني ثم تسجيل الدخول.');
        setMode('login');
        return;
      }
      onAuthenticated(json.user, json.sessionToken);
    } catch {
      setError('تعذر الاتصال بالخادم. يرجى المحاولة مرة أخرى.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-50 px-4 py-10">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="text-2xl font-bold tracking-tight text-slate-900">
            مزامنة المقام مع Rental Gate
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            لوحة التحكم السحابية على Vercel · التقارير والمطابقات والأجهزة المتصلة
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              إنشاء حساب جديد
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              تسجيل الدخول
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="mb-1 block text-xs font-semibold text-slate-700">
                  الاسم الكامل
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  placeholder="مثال: مدير أسطول المقام"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="mb-1 block text-xs font-semibold text-slate-700">
                البريد الإلكتروني
              </label>
              <input
                id="auth-email"
                type="email"
                dir="ltr"
                required
                autoComplete="email"
                placeholder="ops@company.sa"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-1 block text-xs font-semibold text-slate-700">
                كلمة المرور
              </label>
              <input
                id="auth-password"
                type="password"
                dir="ltr"
                required
                minLength={6}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                placeholder="6 أحرف على الأقل"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            {error && (
              <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}
            {info && (
              <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {info}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              {loading
                ? 'جارٍ التحقق...'
                : mode === 'register'
                  ? 'إنشاء الحساب والدخول إلى لوحة التحكم'
                  : 'تسجيل الدخول'}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                setError(null);
                setInfo(null);
                setLoading(true);
                try {
                  const res = await fetch('/api/auth/preview', { method: 'POST' });
                  const json = await res.json();
                  if (!res.ok || !json.ok || !json.sessionToken) {
                    setError('تعذر فتح جلسة المعاينة.');
                    return;
                  }
                  onAuthenticated(json.user, json.sessionToken);
                } catch {
                  setError('تعذر الاتصال بالخادم لفتح جلسة المعاينة.');
                } finally {
                  setLoading(false);
                }
              }}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              معاينة لوحة التحكم فوراً (وضع Sandbox معزول بدون مساس بـ Supabase)
            </button>
          </form>

          <div className="mt-5 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-600">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
              <div>
                <strong>حماية المفاتيح والتشفير:</strong> تُشفّر مفاتيح API وجلسات المنصتين على الخادم بخوارزمية AES-256-GCM ولا تُعرض القيم الخام في المتصفح أو السجلات مطلقاً.
                <div className="mt-1 text-slate-500">
                  مصدر المصادقة الحالي:{' '}
                  {storageMode === 'supabase'
                    ? 'Supabase Auth + Row Level Security'
                    : 'جلسة محلية آمنة (جاهزة للربط مع Supabase Free)'}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 text-center">
          <a
            href="/api/extension/download-zip"
            download="maqam-rentalgate-sync-extension.zip"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-900"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            تحميل حزمة إضافة Chrome (Manifest V3) مباشرة
          </a>
        </div>
      </div>

      <footer className="mt-8 text-center text-xs text-slate-400">
        Maqam – Rental Gate Inventory Sync · متوافق مع Vercel Free وSupabase Free
      </footer>
    </div>
  );
}

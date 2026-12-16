'use client';

import { useState } from 'react';
import { LogOut, ShieldCheck, Database, KeyRound } from 'lucide-react';
import type { AccountUser, CloudUserSettings } from '@/lib/serverStore';

interface AccountSettingsViewProps {
  user: AccountUser;
  storageMode: 'supabase' | 'local';
  settings: CloudUserSettings;
  onSaveSettings: (updates: Partial<CloudUserSettings>) => Promise<void>;
  onSignOut: () => void;
}

export function AccountSettingsView({
  user,
  storageMode,
  settings,
  onSaveSettings,
  onSignOut,
}: AccountSettingsViewProps) {
  const [displayName, setDisplayName] = useState(settings.displayName || user.displayName);
  const [rgReadPath, setRgReadPath] = useState(settings.rgReadPath);
  const [rgUpdatePath, setRgUpdatePath] = useState(settings.rgUpdatePath);
  const [rgUpdateMethod, setRgUpdateMethod] = useState<'PUT' | 'PATCH' | 'POST'>(
    settings.rgUpdateMethod
  );
  const [rgDocsConfirmed, setRgDocsConfirmed] = useState(settings.rgDocsConfirmed);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        displayName: displayName.trim(),
        rgReadPath: rgReadPath.trim(),
        rgUpdatePath: rgUpdatePath.trim(),
        rgUpdateMethod,
        rgDocsConfirmed,
      });
    } finally {
      setSaving(false);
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
              يمكنك تسجيل الدخول من أي جهاز لمشاهدة التقارير التاريخية وإدارة مطابقات الفروع والسيارات.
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

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4 text-sm">
            <div className="text-xs text-slate-500">البريد الإلكتروني للحساب</div>
            <div className="mt-1 font-mono font-semibold text-slate-900" dir="ltr">
              {user.email}
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4 text-sm">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              قاعدة البيانات السحابية
            </div>
            <div className="mt-1 font-semibold text-slate-900">
              {storageMode === 'supabase'
                ? 'Supabase Free متصل (Row Level Security مفعّل)'
                : 'وضع المعاينة المحلي (أضف متغيرات Supabase في Vercel للتخزين الدائم)'}
            </div>
          </div>
        </div>
      </section>

      {/* Non-Secret API Endpoint Reference & Account Form */}
      <form onSubmit={handleSubmit} className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
        <div className="border-b border-slate-100 pb-4">
          <h3 className="text-base font-bold text-slate-900">
            إعدادات الحساب ومسارات API المعتمدة (بدون أي توكنات)
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            تحفظ هذه الصفحة اسم الحساب ومسارات API الرسمية غير السرية فقط لمزامنتها مع إضافة Chrome. لا توجد أي خانة لإدخال توكنات المقام أو Rental Gate هنا حفاظاً على الأمان.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="acc-display-name" className="mb-1 block text-xs font-semibold text-slate-700">
              الاسم الظاهر في لوحة التحكم
            </label>
            <input
              id="acc-display-name"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1 text-xs font-semibold text-slate-700">رابط API المقام المعتمد (للقراءة فقط)</div>
            <div
              dir="ltr"
              className="break-all rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-right font-mono text-xs text-slate-700"
            >
              https://elmakam.net/api/cars/admin-filter/availability-count?page=0&amp;size=50
            </div>
          </div>

          <div>
            <label htmlFor="acc-rg-read" className="mb-1 block text-xs font-semibold text-slate-700">
              مسار قراءة المخزون في Rental Gate (من التوثيق الرسمي)
            </label>
            <input
              id="acc-rg-read"
              type="text"
              dir="ltr"
              placeholder="مثال: inventory/cars (لا تخترع مساراً غير موثق)"
              value={rgReadPath}
              onChange={(e) => setRgReadPath(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="acc-rg-update" className="mb-1 block text-xs font-semibold text-slate-700">
              مسار تعديل المخزون في Rental Gate (من التوثيق الرسمي)
            </label>
            <input
              id="acc-rg-update"
              type="text"
              dir="ltr"
              placeholder="مثال: inventory/cars/{{carId}}"
              value={rgUpdatePath}
              onChange={(e) => setRgUpdatePath(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="acc-rg-method" className="mb-1 block text-xs font-semibold text-slate-700">
              طريقة HTTP المعتمدة لتعديل المخزون في Rental Gate
            </label>
            <select
              id="acc-rg-method"
              value={rgUpdateMethod}
              onChange={(e) => setRgUpdateMethod(e.target.value as 'PUT' | 'PATCH' | 'POST')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
            >
              <option value="PUT">PUT</option>
              <option value="PATCH">PATCH</option>
              <option value="POST">POST</option>
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={rgDocsConfirmed}
            onChange={(e) => setRgDocsConfirmed(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-teal-700"
          />
          <span>أؤكد أن مسارات Rental Gate أعلاه مطابقة للتوثيق الرسمي الفعلي</span>
        </label>

        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
        >
          {saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات الحساب'}
        </button>
      </form>

      {/* Local Token Isolation & Free-Tier Transparency Card */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <KeyRound className="h-4 w-4 text-teal-700" aria-hidden="true" />
            أين تُحفظ توكنات المقام وRental Gate؟
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            لأقصى درجات الأمان، يتم إدخال توكن المقام وتوكن Rental Gate بشكل مستقل داخل <strong>إضافة Chrome</strong> على كل جهاز (<span className="font-mono">chrome.storage.local</span>). يرفض خادم Vercel تلقائياً أي طلب يحتوي على توكنات ولا يحفظها في Supabase أو GitHub إطلاقاً.
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
            توافق الخطة المجانية (Vercel + Supabase + GitHub)
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            يعمل المشروع بالكامل على <strong>Vercel Hobby (مجاني للاستخدام الشخصي والاختبار)</strong> و<strong>Supabase Free (500MB + Auth + RLS)</strong> بدون الحاجة لـ Vercel Cron لأن المزامنة كل 15 دقيقة تعمل عبر <span className="font-mono">Chrome Alarms API</span>. في حال الاستخدام التجاري لفريق أو احتياج مساحة أكبر لاحقاً، قد تتطلب خطة Vercel Pro أو Supabase Pro المدفوعة.
          </p>
        </div>
      </section>
    </div>
  );
}

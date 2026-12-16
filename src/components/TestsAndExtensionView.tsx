'use client';

import { useEffect, useState } from 'react';
import {
  Download,
  Play,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  FileCode2,
  CloudUpload,
  Database,
} from 'lucide-react';
import type { PreFlightTestResult } from '@/core/types';

interface ExtensionFileItem {
  path: string;
  size: number;
  isBinary: boolean;
  preview: string | null;
}

interface TestsAndExtensionViewProps {
  tests: PreFlightTestResult[];
  onRunAllTests: () => Promise<void>;
}

export function TestsAndExtensionView({ tests, onRunAllTests }: TestsAndExtensionViewProps) {
  const [extFiles, setExtFiles] = useState<ExtensionFileItem[]>([]);
  const [selectedFile, setSelectedFile] = useState<string>('manifest.json');
  const [loadingFiles, setLoadingFiles] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/extension/files')
      .then((r) => r.json())
      .then((data) => {
        if (active && data?.ok && Array.isArray(data.files)) {
          setExtFiles(data.files);
        }
      })
      .catch(() => {
        // Ignore gracefully
      })
      .finally(() => {
        if (active) setLoadingFiles(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentFileObj = extFiles.find((f) => f.path === selectedFile) ?? extFiles[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Chrome Extension ZIP Download & Installation Guide */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              حزمة إضافة Google Chrome (Manifest V3 — الإصدار 2.0) جاهزة للتثبيت والربط
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              تحتوي حزمة ZIP على ملفات الإضافة الفعلية: <span className="font-mono">manifest.json</span>،{' '}
              <span className="font-mono">background.js</span> مع <span className="font-mono">chrome.alarms</span> كل 15 دقيقة، وحدة الربط الآمن{' '}
              <span className="font-mono">lib/cloudBridge.js</span>، ولوحة الإعدادات العربية.
            </p>
          </div>
          <a
            href="/api/extension/download-zip"
            download="maqam-rentalgate-sync-extension.zip"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            تحميل ملف ZIP للإضافة
          </a>
        </div>

        <div className="mt-5 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-bold text-slate-900">
            خطوات التثبيت والربط في Google Chrome (لغير المبرمجين)
          </h3>
          <ol className="mt-3 grid grid-cols-1 gap-3 text-sm text-slate-700 md:grid-cols-2 lg:grid-cols-4">
            <li className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="font-mono text-xs font-bold text-teal-700">01</div>
              <div className="mt-1 font-semibold text-slate-900">تحميل وفك ضغط الملف</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                اضغط «تحميل ملف ZIP للإضافة» وفك ضغطه في مجلد ثابت على جهازك دون حذفه لاحقاً.
              </p>
            </li>
            <li className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="font-mono text-xs font-bold text-teal-700">02</div>
              <div className="mt-1 font-semibold text-slate-900">فتح إضافات Chrome</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                اكتب <span className="font-mono text-slate-900" dir="ltr">chrome://extensions</span> وفعّل{' '}
                <strong>وضع مطوّري البرامج (Developer mode)</strong>.
              </p>
            </li>
            <li className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="font-mono text-xs font-bold text-teal-700">03</div>
              <div className="mt-1 font-semibold text-slate-900">تحميل المجلد</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                اضغط <strong>Load unpacked</strong> واختر المجلد المحتوي على{' '}
                <span className="font-mono">manifest.json</span>.
              </p>
            </li>
            <li className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="font-mono text-xs font-bold text-teal-700">04</div>
              <div className="mt-1 font-semibold text-slate-900">ربط الجهاز وإدخال التوكنات</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                أنشئ مفتاح ربط جهاز من تبويب «الأجهزة المتصلة»، والصقه في الإضافة، وأدخل توكن المقام وRental Gate محلياً داخل الإضافة فقط.
              </p>
            </li>
          </ol>
        </div>
      </section>

      {/* Vercel Free + GitHub + Supabase Free Deployment Guide */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900">
            <CloudUpload className="h-5 w-5 text-teal-700" aria-hidden="true" />
            دليل النشر على Vercel Free والربط مع GitHub
          </div>
          <ol className="mt-3 list-decimal space-y-2 pr-5 text-xs leading-relaxed text-slate-700">
            <li>ارفع ملفات المشروع إلى مستودع خاص (Private Repository) على GitHub دون رفع أي ملف <span className="font-mono">.env</span>.</li>
            <li>سجّل الدخول إلى <span className="font-mono" dir="ltr">vercel.com</span> باستخدام حساب GitHub واضغط <strong>Add New Project</strong>.</li>
            <li>اختر المستودع؛ سيتعرف Vercel تلقائياً على إطار <strong>Next.js</strong> وملف <span className="font-mono">vercel.json</span>.</li>
            <li>أضف متغيرات البيئة المذكورة في <span className="font-mono">.env.example</span> داخل إعدادات المشروع في Vercel ثم اضغط <strong>Deploy</strong>.</li>
            <li>بعد النشر، ستحصل على رابط HTTPS فوري ويتفعّل النشر التلقائي (Auto-Deploy) مع كل تحديث جديد في GitHub.</li>
          </ol>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Database className="h-5 w-5 text-teal-700" aria-hidden="true" />
            دليل إعداد Supabase Free وRow Level Security
          </div>
          <ol className="mt-3 list-decimal space-y-2 pr-5 text-xs leading-relaxed text-slate-700">
            <li>أنشئ مشروعاً مجانياً على <span className="font-mono" dir="ltr">supabase.com</span> (خطة Free تتضمن 500MB وAuth وRLS).</li>
            <li>افتح <strong>SQL Editor</strong> والصق محتوى الملف <span className="font-mono">supabase/schema.sql</span> ثم نفّذه لإنشاء الجداول الـ 8 وسياسات RLS.</li>
            <li>انسخ <span className="font-mono">NEXT_PUBLIC_SUPABASE_URL</span> و<span className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</span> و<span className="font-mono">SUPABASE_SERVICE_ROLE_KEY</span> وأضفها في متغيرات بيئة Vercel.</li>
            <li>لا يحتوي مخطط قاعدة البيانات على أي عمود لتوكنات المقام أو Rental Gate لضمان عدم تخزينها سحابياً مطلقاً.</li>
          </ol>
        </div>
      </section>

      {/* 12-Point Pre-Flight Test Suite */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              قائمة الاختبارات الـ 12 المطلوبة قبل تشغيل المزامنة التلقائية
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              تتحقق من عزل التوكنات، جاهزية الأجهزة، مطابقة الفروع والسيارات، المعاينة، تحديث سيارة واحدة، إعادة القراءة، ومنع التحديث المكرر.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onRunAllTests()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            تشغيل الاختبارات الـ 12 الآن
          </button>
        </div>

        <div className="mt-4 divide-y divide-slate-100">
          {tests.map((t) => (
            <div
              key={t.id}
              className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-3">
                <span className="mt-0.5 font-mono text-xs font-semibold text-slate-400 tabular-nums">
                  {String(t.id).padStart(2, '0')}
                </span>
                <div>
                  <div className="text-sm font-semibold text-slate-900">{t.title}</div>
                  <div className="text-xs text-slate-500">{t.detail}</div>
                </div>
              </div>
              <div className="shrink-0">
                {t.status === 'passed' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ناجح
                  </span>
                ) : t.status === 'warning' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    يتطلب إجراء
                  </span>
                ) : t.status === 'failed' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    فشل
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">قيد الانتظار</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Extension Project Files Explorer */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
          <FileCode2 className="h-5 w-5 text-teal-700" aria-hidden="true" />
          <div>
            <h3 className="text-base font-bold text-slate-900">
              ملفات مشروع إضافة Chrome المضمّنة في حزمة ZIP ({extFiles.length} ملفاً)
            </h3>
            <p className="text-xs text-slate-500">
              استعرض أي ملف للتأكد من الشفافية الكاملة وبقاء التوكنات داخل <span className="font-mono">chrome.storage.local</span> فقط.
            </p>
          </div>
        </div>

        {loadingFiles ? (
          <div className="py-6 text-sm text-slate-500">جارٍ تحميل قائمة ملفات الإضافة...</div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-2">
              {extFiles.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setSelectedFile(f.path)}
                  className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left font-mono text-xs transition-colors ${
                    selectedFile === f.path
                      ? 'bg-slate-900 font-semibold text-white'
                      : 'text-slate-700 hover:bg-slate-200/70'
                  }`}
                  dir="ltr"
                >
                  <span className="truncate">{f.path}</span>
                  <span className="shrink-0 opacity-70">{(f.size / 1024).toFixed(1)} KB</span>
                </button>
              ))}
            </div>

            <div className="lg:col-span-2">
              {currentFileObj ? (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950 text-slate-100">
                  <div
                    className="flex items-center justify-between border-b border-slate-800 px-4 py-2 font-mono text-xs text-slate-400"
                    dir="ltr"
                  >
                    <span>extension/{currentFileObj.path}</span>
                    <span>{currentFileObj.size} bytes</span>
                  </div>
                  <pre
                    dir="ltr"
                    className="max-h-96 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-200"
                  >
                    {currentFileObj.isBinary
                      ? `[ملف صورة PNG ثنائي صالح — ${currentFileObj.size} بايت]`
                      : currentFileObj.preview}
                  </pre>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  GitBranch,
  GitCommitHorizontal,
  RefreshCw,
  Rocket,
  XCircle,
} from 'lucide-react';
import type { DeploymentCenterStatus, LanguageCode } from '@/core/types';

interface DeploymentCenterViewProps {
  sessionToken: string;
  lang: LanguageCode;
}

export function DeploymentCenterView({ sessionToken, lang }: DeploymentCenterViewProps) {
  const isEn = lang === 'en';
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<DeploymentCenterStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/deployment', {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'تعذر قراءة حالة النشر التلقائي.');
        return;
      }
      setStatus(json.deployment as DeploymentCenterStatus);
    } catch {
      setError('تعذر الاتصال بخدمة متابعة النشر.');
    } finally {
      setLoading(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="text-xs font-medium text-teal-700">
              GitHub ↔ Vercel Automatic Deployment Center · Zero Manual Redeploy
            </div>
            <h2 className="mt-1 text-base font-bold text-slate-900">
              {isEn
                ? 'Automatic GitHub–Vercel CI/CD & Deployment History'
                : 'مركز النشر التلقائي عبر GitHub وVercel (بدون Redeploy يدوي)'}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              عند رفع أي Commit جديد على فرع الإنتاج، ينفّذ GitHub Actions فحص TypeScript والاختبارات الآلية وبناء الإنتاج، ثم ينشر Vercel النسخة الجديدة تلقائياً دون استبدال النسخة الحية إذا فشل البناء.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStatus()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Refresh' : 'تحديث الحالة'}</span>
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            {error}
          </div>
        )}

        {status && (
          <>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 p-4">
                <div className="text-xs text-slate-500">ربط GitHub</div>
                <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  {status.githubConnected ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <XCircle className="h-4 w-4 text-amber-600" />
                  )}
                  <span>{status.githubConnected ? 'متصل' : 'بانتظار ربط المستودع'}</span>
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-slate-500" dir="ltr">
                  {status.repository || 'غير مرتبط بعد'}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <div className="text-xs text-slate-500">النشر التلقائي على Vercel</div>
                <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Rocket className="h-4 w-4 text-teal-700" />
                  <span>{status.autoDeployEnabled ? 'مفعّل تلقائياً' : 'جاهز للربط'}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Preview Deployments: {status.previewDeploymentsEnabled ? 'مفعّلة' : 'معطّلة'}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <div className="text-xs text-slate-500">فرع الإنتاج (Production Branch)</div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-sm font-bold text-slate-900">
                  <GitBranch className="h-4 w-4 text-slate-600" />
                  <span>{status.productionBranch}</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500" dir="ltr">
                  {status.ciWorkflowPath}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <div className="text-xs text-slate-500">آخر Commit</div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-sm font-bold text-slate-900">
                  <GitCommitHorizontal className="h-4 w-4 text-slate-600" />
                  <span>{status.lastCommit?.shortSha || '—'}</span>
                </div>
                <div className="mt-1 truncate text-[11px] text-slate-500">
                  {status.lastCommit?.message || 'لا يوجد سجل Git محلي'}
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
              {status.buildCheckNote}
            </div>
          </>
        )}
      </section>

      {/* Deployment History */}
      {status && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-6 py-4">
            <h3 className="text-sm font-bold text-slate-900">
              {isEn ? 'Deployment History & Build Status' : 'سجل عمليات النشر وحالة البناء (Deployment History)'}
            </h3>
          </div>
          {status.deployments.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              لا توجد عمليات نشر مسجلة بعد. اربط المستودع في Vercel أو أضف VERCEL_TOKEN وVERCEL_PROJECT_ID في متغيرات الخادم.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">البيئة</th>
                    <th className="px-4 py-2.5 font-semibold">الحالة</th>
                    <th className="px-4 py-2.5 font-semibold">الفرع</th>
                    <th className="px-4 py-2.5 font-semibold">Commit SHA</th>
                    <th className="px-4 py-2.5 font-semibold">الرسالة / تفاصيل الخطأ</th>
                    <th className="px-4 py-2.5 font-semibold">الوقت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {status.deployments.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{d.environment}</td>
                      <td className="px-4 py-2.5 font-mono font-bold">
                        <span
                          className={
                            d.status === 'READY'
                              ? 'text-emerald-700'
                              : d.status === 'ERROR'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }
                        >
                          {d.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">{d.branch}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">
                        {d.commitSha ? d.commitSha.slice(0, 7) : '—'}
                      </td>
                      <td className="max-w-md truncate px-4 py-2.5 text-slate-600">
                        {d.buildError ? (
                          <span className="text-red-700">{d.buildError}</span>
                        ) : (
                          d.commitMessage
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                        {new Date(d.createdAt).toLocaleString('ar-SA')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

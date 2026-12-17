'use client';

import { CheckCircle2, Compass, Database, Loader2, Play, XCircle } from 'lucide-react';
import type { DiscoveryWorkflowRun, LanguageCode, PlatformId } from '@/core/types';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';

interface AutoDiscoveryViewProps {
  workspace: CloudWorkspaceSnapshot;
  lang: LanguageCode;
  isDiscovering: boolean;
  onRunDiscoveryForPlatform: (service: PlatformId) => Promise<{ ok: boolean; run?: DiscoveryWorkflowRun }>;
}

export function AutoDiscoveryView({
  workspace,
  lang,
  isDiscovering,
  onRunDiscoveryForPlatform,
}: AutoDiscoveryViewProps) {
  const isEn = lang === 'en';

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="text-xs font-medium text-teal-700">
              10-Step Automatic Discovery & Import Pipeline
            </div>
            <h2 className="mt-1 text-base font-bold text-slate-900">
              {isEn ? 'Automatic Endpoint, Branch & Car Discovery' : 'الاكتشاف والسحب التلقائي للمسارات والفروع والسيارات'}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              يعمل هذا المحرك تلقائياً بمجرد حفظ بيانات المصادقة في «مركز التكامل» وكذلك في الجدولة الخلفية كل 15 دقيقة. يمكنك أيضاً إعادة تشغيل دورة الاكتشاف الكاملة لأي منصة يدوياً عند الحاجة دون حذف أي بيانات سابقة عند الفشل.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isDiscovering}
              onClick={() => void onRunDiscoveryForPlatform('maqam')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {isDiscovering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isEn ? 'Discover Al Maqam' : 'اكتشاف وسحب المقام'}</span>
            </button>
            <button
              type="button"
              disabled={isDiscovering}
              onClick={() => void onRunDiscoveryForPlatform('rentalgate')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {isDiscovering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isEn ? 'Discover Rental Gate' : 'اكتشاف وسحب Rental Gate'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Discovered Endpoints Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            {isEn ? 'Discovered Read-Only Endpoints' : 'مسارات API المكتشفة والمفحوصة (GET فقط)'}
          </h3>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {workspace.discoveredEndpoints.length} مسار
          </span>
        </div>
        {workspace.discoveredEndpoints.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            لم تُنفَّذ دورة اكتشاف بعد في هذه الجلسة. شغّل الاكتشاف لإحدى المنصتين أعلاه أو عبر معالج الربط.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">المنصة</th>
                  <th className="px-4 py-2.5 font-semibold">المورد</th>
                  <th className="px-4 py-2.5 font-semibold">المسار (GET)</th>
                  <th className="px-4 py-2.5 font-semibold">HTTP</th>
                  <th className="px-4 py-2.5 font-semibold">الحالة</th>
                  <th className="px-4 py-2.5 font-semibold">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.discoveredEndpoints.map((ep) => (
                  <tr key={ep.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {ep.service === 'maqam' ? 'Al Maqam' : 'Rental Gate'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">{ep.resourceType}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-800" dir="ltr">
                      {ep.path}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700">
                      {ep.httpStatus ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 font-semibold">
                      <span
                        className={
                          ep.status === 'verified'
                            ? 'text-emerald-700'
                            : ep.status === 'auth_required'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }
                      >
                        {ep.status}
                      </span>
                    </td>
                    <td className="max-w-md truncate px-4 py-2.5 text-slate-600" title={ep.reason}>
                      {ep.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Discovery Workflow Runs & Automatic Backups */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-2">
          <div className="border-b border-slate-100 px-6 py-4">
            <h3 className="text-sm font-bold text-slate-900">سجل دورات الاكتشاف التلقائي الأخيرة</h3>
          </div>
          {workspace.discoveryRuns.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">لا توجد دورات مسجلة بعد.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {workspace.discoveryRuns.slice(0, 5).map((run) => (
                <div key={run.runId} className="p-4 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-slate-900">
                      {run.overallStatus === 'completed' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : run.overallStatus === 'auth_required' ? (
                        <Compass className="h-4 w-4 text-amber-600" />
                      ) : (
                        <XCircle className="h-4 w-4 text-red-600" />
                      )}
                      <span>{run.service === 'maqam' ? 'Al Maqam' : 'Rental Gate'}</span>
                      <span className="font-normal text-slate-500">· {run.overallStatus}</span>
                    </div>
                    <span className="font-mono tabular-nums text-slate-500">
                      فروع: {run.branchesImported} · سيارات: {run.carsImported} · صفحات: {run.pagesRetrieved}
                    </span>
                  </div>
                  {run.missingRequirements.length > 0 && (
                    <div className="text-amber-800">{run.missingRequirements[0]}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h3 className="text-sm font-bold text-slate-900">النسخ الاحتياطي التلقائي</h3>
            <Database className="h-4 w-4 text-slate-400" />
          </div>
          {workspace.backupSnapshots.length === 0 ? (
            <div className="p-5 text-xs text-slate-500">
              يُنشئ النظام نسخة احتياطية تلقائية قبل أي استبدال للكتالوج الحي لضمان عدم فقدان البيانات.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {workspace.backupSnapshots.slice(0, 6).map((b) => (
                <div key={b.id} className="px-5 py-3 text-xs">
                  <div className="font-semibold text-slate-800">{b.reason}</div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                    MQ {b.maqamBranchesCount}/{b.maqamCarsCount} · RG {b.rgBranchesCount}/{b.rgCarsCount}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

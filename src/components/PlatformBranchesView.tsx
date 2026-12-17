'use client';

import { useMemo, useState } from 'react';
import { RefreshCw, Search, Code2, ShieldAlert, CheckCircle2 } from 'lucide-react';
import type { BranchRecord, PlatformId } from '@/core/types';
import { formatArDateTime } from '@/core/format';

interface PlatformBranchesViewProps {
  service: PlatformId;
  branches: BranchRecord[];
  defaultBranchesPath?: string;
  isPulling: boolean;
  lastPullSummary: {
    ok: boolean;
    message: string;
    httpStatus?: number;
    pagesFetched?: number;
  } | null;
  onPullPlatform: (service: PlatformId, branchesPath?: string) => Promise<void>;
}

export function PlatformBranchesView({
  service,
  branches,
  defaultBranchesPath = '',
  isPulling,
  lastPullSummary,
  onPullPlatform,
}: PlatformBranchesViewProps) {
  const [searchText, setSearchText] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [customBranchesPath, setCustomBranchesPath] = useState(defaultBranchesPath);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const isMaqam = service === 'maqam';
  const title = isMaqam ? 'فروع نظام المقام (Al Maqam Branches)' : 'فروع نظام Rental Gate (Rental Gate Branches)';
  const portalUrl = isMaqam ? 'https://admin.almaqamrc.com.sa/cars' : 'https://vendor.rentalgate.net/';

  const cities = useMemo(() => {
    const s = new Set<string>();
    for (const b of branches) {
      if (b.city) s.add(b.city);
    }
    return Array.from(s);
  }, [branches]);

  const filtered = useMemo(() => {
    return branches.filter((b) => {
      if (cityFilter !== 'all' && b.city !== cityFilter) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        return (
          b.id.toLowerCase().includes(q) ||
          b.name.toLowerCase().includes(q) ||
          (b.nameAr || '').toLowerCase().includes(q) ||
          (b.nameEn || '').toLowerCase().includes(q) ||
          (b.city || '').toLowerCase().includes(q) ||
          (b.companyName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [branches, cityFilter, searchText]);

  const liveCount = branches.filter((b) => b.dataSource === 'live_api').length;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">
              {isMaqam ? 'SOURCE PLATFORM' : 'TARGET PLATFORM'} ·{' '}
              <span className="font-mono" dir="ltr">
                {portalUrl}
              </span>
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900">{title}</h2>
            <p className="mt-1 text-sm text-slate-600">
              سحب مستقل لجميع صفحات الفروع (Pagination تلقائي). في حال فشل الاتصال لا تُحذف أي فروع مخزنة مسبقاً ولا تتأثر المنصة الأخرى.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              dir="ltr"
              aria-label="مسار الفروع الاختياري"
              placeholder="مسار فروع مخصص (اختياري، مثل /branches)"
              value={customBranchesPath}
              onChange={(e) => setCustomBranchesPath(e.target.value)}
              className="w-64 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
            />
            <button
              type="button"
              disabled={isPulling}
              onClick={() => void onPullPlatform(service, customBranchesPath.trim() || undefined)}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${isPulling ? 'animate-spin' : ''}`} aria-hidden="true" />
              {isPulling ? 'جارٍ سحب جميع الصفحات...' : 'سحب جميع الفروع (Paginated)'}
            </button>
          </div>
        </div>

        {/* Summary Metadata Bar */}
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
          <span>
            إجمالي الفروع المحفوظة:{' '}
            <strong className="font-mono tabular-nums text-slate-900">{branches.length}</strong>
          </span>
          <span>
            مصدر البيانات الحالي:{' '}
            <strong className={liveCount > 0 ? 'text-emerald-700' : 'text-amber-700'}>
              {liveCount > 0
                ? `بيانات API حية (${liveCount})`
                : 'بيانات معاينة محلية (preview_seed — بانتظار بيانات اعتماد الخادم)'}
            </strong>
          </span>
        </div>

        {lastPullSummary && (
          <div
            className={`mt-4 flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
              lastPullSummary.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-amber-200 bg-amber-50 text-amber-950'
            }`}
          >
            {lastPullSummary.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            ) : (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            )}
            <div>
              <div className="font-semibold">{lastPullSummary.message}</div>
              {!lastPullSummary.ok && (
                <div className="mt-0.5 text-amber-800">
                  حماية البيانات مفعّلة: تم الإبقاء على الفروع المخزنة سابقاً دون حذف.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Filter Controls */}
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              aria-label="بحث في الفروع"
              placeholder="ابحث برقم الفرع أو الاسم العربي/الإنجليزي أو الشركة..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 py-2 pr-9 pl-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <select
            aria-label="تصفية حسب المدينة"
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">جميع المدن ({cities.length})</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Branch ID</th>
                <th className="px-4 py-3">الاسم بالعربية / الإنجليزية</th>
                <th className="px-4 py-3">المدينة والعنوان</th>
                <th className="px-4 py-3">الشركة المشغلة</th>
                <th className="px-4 py-3">الحالة</th>
                <th className="px-4 py-3">بيانات التواصل</th>
                <th className="px-4 py-3">آخر سحب</th>
                <th className="px-4 py-3">البيانات الخام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3.5 align-top font-mono text-xs font-semibold text-slate-900">
                    {b.id}
                    <div className="mt-1 font-sans text-[11px] font-normal text-slate-500">
                      {b.dataSource === 'live_api' ? 'API حي' : 'معاينة محلية'}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-semibold text-slate-900">{b.nameAr || b.name}</div>
                    {b.nameEn && (
                      <div className="mt-0.5 text-xs text-slate-500" dir="ltr">
                        {b.nameEn}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-medium text-slate-800">{b.city || '—'}</div>
                    <div className="mt-0.5 text-xs text-slate-500">{b.address || 'غير متوفر من المصدر'}</div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="text-slate-800">{b.companyName || '—'}</div>
                    {b.companyId && (
                      <div className="font-mono text-xs text-slate-500">{b.companyId}</div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <span
                      className={`text-xs font-semibold ${
                        b.status === 'active' || b.status === 'true'
                          ? 'text-emerald-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {b.status || '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs text-slate-600">
                    {b.contactPhone || b.contactEmail ? (
                      <div>
                        {b.contactPhone && <div dir="ltr">{b.contactPhone}</div>}
                        {b.contactEmail && <div dir="ltr">{b.contactEmail}</div>}
                      </div>
                    ) : (
                      <span className="text-slate-400">غير مصرح / غير متوفر</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                    {formatArDateTime(b.lastSyncedAt)}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <button
                      type="button"
                      onClick={() => setExpandedId(expandedId === b.id ? null : b.id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      {expandedId === b.id ? 'إخفاء' : 'JSON'}
                    </button>
                    {expandedId === b.id && (
                      <pre
                        dir="ltr"
                        className="mt-2 max-w-xs overflow-x-auto rounded bg-slate-900 p-2 text-[11px] text-slate-100"
                      >
                        {JSON.stringify(b.rawPayload ?? { id: b.id, name: b.name, city: b.city, source: b.dataSource }, null, 2)}
                      </pre>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

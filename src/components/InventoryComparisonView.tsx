'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import type { CloudWorkspaceSnapshot } from '@/lib/serverStore';
import { CAR_MAPPING_STATUS_AR, buildInventoryComparisonRows } from '@/core/syncEngine';
import { formatArDateTime } from '@/core/format';
import type { NavTab } from './Sidebar';

interface InventoryComparisonViewProps {
  workspace: CloudWorkspaceSnapshot;
  onNavigate: (tab: NavTab) => void;
}

export function InventoryComparisonView({ workspace, onNavigate }: InventoryComparisonViewProps) {
  const [filterAction, setFilterAction] = useState<'all' | 'diff' | 'matched' | 'blocked'>('all');
  const [searchText, setSearchText] = useState('');

  const rows = useMemo(
    () =>
      buildInventoryComparisonRows({
        maqamInventory: workspace.maqamInventory,
        rgInventory: workspace.rgInventory,
        branchMappings: workspace.branchMappings,
        carMappings: workspace.carMappings,
        rgWriteConfigured: Boolean(
          workspace.settings.rgDocsConfirmed && workspace.settings.rgUpdatePath.trim()
        ),
      }),
    [workspace]
  );

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (filterAction === 'diff' && (r.stockDiff === null || r.stockDiff === 0)) return false;
      if (filterAction === 'matched' && r.stockDiff !== 0) return false;
      if (
        filterAction === 'blocked' &&
        r.proposedAction !== 'blocked_unconfirmed' &&
        r.proposedAction !== 'blocked_write_unconfirmed'
      ) {
        return false;
      }
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        return (
          r.maqamCarName.toLowerCase().includes(q) ||
          (r.rgCarName || '').toLowerCase().includes(q) ||
          r.maqamBranchName.toLowerCase().includes(q) ||
          (r.rgBranchName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [rows, filterAction, searchText]);

  const diffCount = rows.filter((r) => r.stockDiff !== null && r.stockDiff !== 0).length;
  const equalCount = rows.filter((r) => r.stockDiff === 0).length;
  const blockedCount = rows.filter(
    (r) => r.proposedAction === 'blocked_unconfirmed' || r.proposedAction === 'blocked_write_unconfirmed'
  ).length;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              محرك مقارنة المخزون (Inventory Comparison)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              مقارنة مباشرة لكل سيارة مرتبطة بين المقام وRental Gate: المخزون الحالي في المصدر والهدف، الفرق، حالة المطابقة، والتغيير المقترح قبل التنفيذ.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('sync-preview')}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
          >
            الانتقال إلى معاينة التغييرات (Sync Preview)
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-xs text-slate-500">إجمالي السجلات المقارنة</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
              {rows.length}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-xs text-slate-500">سجلات بها فرق مخزون</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-teal-700">
              {diffCount}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-xs text-slate-500">سجلات متطابقة تماماً</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700">
              {equalCount}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-xs text-slate-500">موقوفة للحماية / بانتظار الاعتماد</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-700">
              {blockedCount}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              aria-label="بحث في مقارنة المخزون"
              placeholder="ابحث باسم السيارة أو الفرع..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 py-2 pr-9 pl-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {[
              { id: 'all', label: `الكل (${rows.length})` },
              { id: 'diff', label: `بها فرق (${diffCount})` },
              { id: 'matched', label: `متطابقة (${equalCount})` },
              { id: 'blocked', label: `موقوفة (${blockedCount})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterAction(tab.id as typeof filterAction)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  filterAction === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">السيارة في المقام</th>
                <th className="px-4 py-3">السيارة في Rental Gate</th>
                <th className="px-4 py-3">الفرع في المنصتين</th>
                <th className="px-4 py-3">مخزون المقام</th>
                <th className="px-4 py-3">مخزون Rental Gate</th>
                <th className="px-4 py-3">الفرق</th>
                <th className="px-4 py-3">حالة المطابقة</th>
                <th className="px-4 py-3">آخر تحديث</th>
                <th className="px-4 py-3">التغيير المقترح</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((row) => (
                <tr key={row.comparisonKey} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-semibold text-slate-900">{row.maqamCarName}</div>
                    <div className="font-mono text-xs text-slate-500">{row.maqamCarId}</div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-medium text-slate-800">{row.rgCarName || '— غير مرتبطة'}</div>
                    {row.rgCarId && (
                      <div className="font-mono text-xs text-slate-500">{row.rgCarId}</div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs">
                    <div className="text-slate-900">المقام: {row.maqamBranchName}</div>
                    <div className="mt-0.5 text-slate-500">
                      RG: {row.rgBranchName || 'فرع غير مطابق'}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top font-mono text-sm font-bold tabular-nums text-slate-900">
                    {row.sourceStock}
                  </td>
                  <td className="px-4 py-3.5 align-top font-mono text-sm tabular-nums text-slate-700">
                    {row.targetStock ?? '—'}
                  </td>
                  <td className="px-4 py-3.5 align-top font-mono text-sm font-bold tabular-nums">
                    {row.stockDiff === null ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <span
                        dir="ltr"
                        className={
                          row.stockDiff > 0
                            ? 'text-emerald-700'
                            : row.stockDiff < 0
                              ? 'text-red-700'
                              : 'text-slate-500'
                        }
                      >
                        {row.stockDiff > 0 ? `+${row.stockDiff}` : row.stockDiff}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <span
                      className={`text-xs font-semibold ${
                        row.mappingStatus === 'Matched'
                          ? 'text-emerald-700'
                          : row.mappingStatus === 'Conflict'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {CAR_MAPPING_STATUS_AR[row.mappingStatus]}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                    {formatArDateTime(row.lastUpdatedAt)}
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs text-slate-700">
                    {row.proposedReason}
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

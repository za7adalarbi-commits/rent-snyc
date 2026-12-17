'use client';

import { useMemo, useState } from 'react';
import { RefreshCw, Search, Code2, ShieldAlert, CheckCircle2 } from 'lucide-react';
import type { CarRecord, PlatformId } from '@/core/types';
import { formatArDateTime } from '@/core/format';

interface PlatformCarsViewProps {
  service: PlatformId;
  cars: CarRecord[];
  isPulling: boolean;
  lastPullSummary: {
    ok: boolean;
    message: string;
    httpStatus?: number;
    pagesFetched?: number;
  } | null;
  onPullPlatform: (service: PlatformId) => Promise<void>;
}

export function PlatformCarsView({
  service,
  cars,
  isPulling,
  lastPullSummary,
  onPullPlatform,
}: PlatformCarsViewProps) {
  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedCarId, setSelectedCarId] = useState<string | null>(null);

  const isMaqam = service === 'maqam';
  const title = isMaqam ? 'سيارات نظام المقام (Al Maqam Cars)' : 'سيارات Rental Gate (Rental Gate Cars)';

  const categories = useMemo(() => {
    const s = new Set<string>();
    for (const c of cars) {
      if (c.category) s.add(c.category);
    }
    return Array.from(s);
  }, [cars]);

  const filtered = useMemo(() => {
    return cars.filter((c) => {
      if (categoryFilter !== 'all' && c.category !== categoryFilter) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        return (
          c.id.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          (c.nameAr || '').toLowerCase().includes(q) ||
          (c.nameEn || '').toLowerCase().includes(q) ||
          (c.brand || '').toLowerCase().includes(q) ||
          (c.model || '').toLowerCase().includes(q) ||
          (c.modelYear || '').includes(q) ||
          (c.branchName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [cars, categoryFilter, searchText]);

  const liveCount = cars.filter((c) => c.dataSource === 'live_api').length;
  const inspectedCar = selectedCarId ? cars.find((c) => c.id === selectedCarId) ?? null : null;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">
              {isMaqam ? 'SOURCE CATALOG · GET /cars/admin-filter/availability-count' : 'TARGET CATALOG · GET /cars/search'}
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900">{title}</h2>
            <p className="mt-1 text-sm text-slate-600">
              يعرض جميع الحقول المتاحة ديناميكياً من واجهة API (الماركة، الموديل، السنة، المواصفات، الأسعار، المخزون، ومصدر كل حقل) دون افتراض أو اختراع أي حقل غير موجود.
            </p>
          </div>
          <button
            type="button"
            disabled={isPulling}
            onClick={() => void onPullPlatform(service)}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-4 w-4 ${isPulling ? 'animate-spin' : ''}`} aria-hidden="true" />
            {isPulling ? 'جارٍ سحب جميع السيارات...' : 'سحب جميع السيارات (Paginated)'}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
          <span>
            إجمالي السيارات:{' '}
            <strong className="font-mono tabular-nums text-slate-900">{cars.length}</strong>
          </span>
          <span>
            المصدر:{' '}
            <strong className={liveCount > 0 ? 'text-emerald-700' : 'text-amber-700'}>
              {liveCount > 0
                ? `بيانات API حية (${liveCount})`
                : 'بيانات معاينة محلية (preview_seed)'}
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
            <div>{lastPullSummary.message}</div>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              aria-label="بحث في السيارات"
              placeholder="ابحث بالاسم أو الماركة أو الموديل أو السنة أو الفرع..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 py-2 pr-9 pl-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <select
            aria-label="تصفية حسب الفئة"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">جميع الفئات ({categories.length})</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Car ID</th>
                <th className="px-4 py-3">السيارة (عربي / إنجليزي)</th>
                <th className="px-4 py-3">الماركة والموديل والسنة</th>
                <th className="px-4 py-3">الفئة والمواصفات</th>
                <th className="px-4 py-3">الفرع / الشركة</th>
                <th className="px-4 py-3">الأسعار (يومي/أسبوعي/شهري)</th>
                <th className="px-4 py-3">المخزون والتوفر</th>
                <th className="px-4 py-3">التفاصيل والخام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((car) => (
                <tr key={car.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3.5 align-top font-mono text-xs font-semibold text-slate-900">
                    {car.id}
                    <div className="mt-1 font-sans text-[11px] font-normal text-slate-500">
                      {car.dataSource === 'live_api' ? 'API حي' : 'معاينة'}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-semibold text-slate-900">{car.nameAr || car.name}</div>
                    {car.nameEn && (
                      <div className="mt-0.5 text-xs text-slate-500" dir="ltr">
                        {car.nameEn}
                      </div>
                    )}
                    {car.plateNumber && (
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        اللوحة: {car.plateNumber}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs">
                    <div className="font-semibold text-slate-800">
                      {car.brand || '—'} · {car.model || '—'}
                    </div>
                    <div className="mt-0.5 font-mono tabular-nums text-slate-600">
                      موديل {car.modelYear || '—'}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs text-slate-700">
                    <div className="font-medium text-slate-900">
                      {car.category || '—'} {car.carType ? `(${car.carType})` : ''}
                    </div>
                    <div className="mt-0.5 text-slate-500">
                      {[
                        car.transmission,
                        car.fuelType,
                        car.seats ? `${car.seats} مقاعد` : null,
                        car.doors ? `${car.doors} أبواب` : null,
                        car.color,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs">
                    <div className="text-slate-800">{car.branchName || car.branchId || '—'}</div>
                    {car.companyId && (
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {car.companyId}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums text-slate-700">
                    <div>يومي: {car.dailyPrice !== null && car.dailyPrice !== undefined ? `${car.dailyPrice} ر.س` : '—'}</div>
                    <div className="text-slate-500">
                      أسبوعي: {car.weeklyPrice ?? '—'} · شهري: {car.monthlyPrice ?? '—'}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-mono text-sm font-bold tabular-nums text-slate-900">
                      {car.currentStock ?? '—'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {car.activeStatus || (car.availability ? 'متاحة' : '—')}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <button
                      type="button"
                      onClick={() => setSelectedCarId(selectedCarId === car.id ? null : car.id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      فحص الحقول
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {inspectedCar && (
        <section className="rounded-lg border border-slate-300 bg-slate-900 p-5 text-slate-100">
          <div className="flex items-center justify-between border-b border-slate-700 pb-3">
            <div>
              <h3 className="text-sm font-bold text-white">
                مصدر الحقول والبيانات الخام المنقّحة — {inspectedCar.name} ({inspectedCar.id})
              </h3>
              <div className="mt-0.5 text-xs text-slate-400">
                آخر مزامنة: {formatArDateTime(inspectedCar.lastSyncedAt)} · المصدر: {inspectedCar.dataSource}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCarId(null)}
              className="rounded border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:bg-slate-800"
            >
              إغلاق
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <div className="mb-1.5 text-xs font-semibold text-teal-400">
                خريطة مصدر الحقول (Field Provenance)
              </div>
              <pre dir="ltr" className="max-h-64 overflow-auto rounded bg-slate-950 p-3 text-xs">
                {JSON.stringify(
                  inspectedCar.fieldProvenance ?? { note: 'بيانات معاينة محلية — عند السحب الحي يظهر هنا اسم الحقل الفعلي من API لكل قيمة.' },
                  null,
                  2
                )}
              </pre>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-semibold text-teal-400">
                لقطة Raw Payload (منقّحة من أي أسرار)
              </div>
              <pre dir="ltr" className="max-h-64 overflow-auto rounded bg-slate-950 p-3 text-xs">
                {JSON.stringify(inspectedCar.rawPayload ?? inspectedCar, null, 2)}
              </pre>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

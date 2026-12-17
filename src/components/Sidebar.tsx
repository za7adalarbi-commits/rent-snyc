'use client';

import {
  LayoutDashboard,
  Building2,
  CarFront,
  GitCompareArrows,
  Eye,
  History,
  Activity,
  KeyRound,
  AlertOctagon,
  Wrench,
  Link2,
  X,
} from 'lucide-react';
import type { AccountUser } from '@/lib/serverStore';

export type NavTab =
  | 'dashboard'
  | 'maqam-branches'
  | 'rg-branches'
  | 'maqam-cars'
  | 'rg-cars'
  | 'branch-mapping'
  | 'car-mapping'
  | 'inventory-comparison'
  | 'sync-preview'
  | 'sync-history'
  | 'api-health'
  | 'auth-settings'
  | 'error-logs'
  | 'dev-diagnostics';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  user: AccountUser;
  storageMode: 'supabase' | 'local';
  counts: {
    maqamBranches: number;
    rgBranches: number;
    maqamCars: number;
    rgCars: number;
    errors: number;
  };
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavGroup {
  heading: string;
  items: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard; countKey?: keyof SidebarProps['counts'] }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'نظرة عامة ومصادر البيانات',
    items: [
      { id: 'dashboard', label: 'لوحة التحكم (Dashboard)', icon: LayoutDashboard },
      { id: 'maqam-branches', label: 'فروع المقام', icon: Building2, countKey: 'maqamBranches' },
      { id: 'rg-branches', label: 'فروع Rental Gate', icon: Building2, countKey: 'rgBranches' },
      { id: 'maqam-cars', label: 'سيارات المقام', icon: CarFront, countKey: 'maqamCars' },
      { id: 'rg-cars', label: 'سيارات Rental Gate', icon: CarFront, countKey: 'rgCars' },
    ],
  },
  {
    heading: 'المطابقة ومقارنة المخزون',
    items: [
      { id: 'branch-mapping', label: 'مطابقة الفروع', icon: Link2 },
      { id: 'car-mapping', label: 'مطابقة السيارات', icon: Link2 },
      { id: 'inventory-comparison', label: 'مقارنة المخزون', icon: GitCompareArrows },
    ],
  },
  {
    heading: 'المزامنة والسجل والاستعادة',
    items: [
      { id: 'sync-preview', label: 'معاينة التغييرات (Sync Preview)', icon: Eye },
      { id: 'sync-history', label: 'سجل المزامنات والاستعادة', icon: History },
    ],
  },
  {
    heading: 'المصادقة والصحة والتشخيص',
    items: [
      { id: 'api-health', label: 'صحة واجهات API والجدولة', icon: Activity },
      { id: 'auth-settings', label: 'إعدادات المصادقة', icon: KeyRound },
      { id: 'error-logs', label: 'سجل الأخطاء', icon: AlertOctagon, countKey: 'errors' },
      { id: 'dev-diagnostics', label: 'تشخيص المطورين والإضافة', icon: Wrench },
    ],
  },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  user,
  storageMode,
  counts,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
        <div>
          <div className="text-sm font-bold tracking-tight text-white">
            تكامل المقام ↔ Rental Gate
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Al Maqam ↔ Rental Gate Integration
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="إغلاق القائمة"
          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Account & Storage Metadata */}
      <div className="border-b border-slate-800 px-5 py-3 text-xs">
        <div className="truncate font-semibold text-white">{user.displayName}</div>
        <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400" dir="ltr">
          {user.email}
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
          <span>{storageMode === 'supabase' ? 'Supabase RLS' : 'بيئة محلية / Vercel'}</span>
          <span className="font-mono text-teal-400">Cron 15m</span>
        </div>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3" aria-label="أقسام النظام الأربعة عشر">
        {NAV_GROUPS.map((group) => (
          <div key={group.heading}>
            <div className="px-3 pb-1.5 text-[11px] font-semibold text-slate-500">
              {group.heading}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const badgeCount = item.countKey ? counts[item.countKey] : undefined;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      onCloseMobile();
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-right text-xs font-medium transition-colors ${
                      active
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {badgeCount !== undefined && (
                      <span
                        className={`shrink-0 font-mono text-[11px] tabular-nums ${
                          active
                            ? 'text-teal-100'
                            : item.countKey === 'errors' && badgeCount > 0
                              ? 'font-bold text-red-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-800 px-5 py-3 text-[11px] text-slate-400">
        <div>Vercel Backend + Supabase RLS + Chrome MV3</div>
        <div className="mt-0.5 text-slate-500">مصادقة الخادم معزولة عن المتصفح</div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-[276px] shrink-0 lg:block">{navContent}</aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="القائمة الرئيسية"
        >
          <div className="w-[280px] max-w-[85vw] shrink-0 shadow-xl">{navContent}</div>
          <button
            type="button"
            aria-label="إغلاق الخلفية"
            onClick={onCloseMobile}
            className="flex-1 bg-slate-950/50"
          />
        </div>
      )}
    </>
  );
}

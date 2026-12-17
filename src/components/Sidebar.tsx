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
  PlugZap,
  ShieldCheck,
  SearchCode,
  Compass,
  Rocket,
} from 'lucide-react';
import type { LanguageCode } from '@/core/types';
import type { AccountUser } from '@/lib/serverStore';

export type NavTab =
  | 'dashboard'
  | 'integration-center'
  | 'credentials-manager'
  | 'api-explorer'
  | 'auto-discovery'
  | 'deployment-center'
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
  lang: LanguageCode;
  counts: {
    maqamBranches: number;
    rgBranches: number;
    maqamCars: number;
    rgCars: number;
    discoveredEndpoints: number;
    errors: number;
  };
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavGroup {
  headingAr: string;
  headingEn: string;
  items: Array<{
    id: NavTab;
    labelAr: string;
    labelEn: string;
    icon: typeof LayoutDashboard;
    countKey?: keyof SidebarProps['counts'];
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    headingAr: 'التكامل والاكتشاف والنشر التلقائي',
    headingEn: 'Integration, Discovery & Deployment',
    items: [
      { id: 'dashboard', labelAr: 'لوحة التحكم', labelEn: 'Dashboard', icon: LayoutDashboard },
      { id: 'integration-center', labelAr: 'مركز التكامل (Wizard)', labelEn: 'Integration Center', icon: PlugZap },
      { id: 'credentials-manager', labelAr: 'خزنة المفاتيح المشفرة', labelEn: 'Credentials Manager', icon: ShieldCheck },
      { id: 'api-explorer', labelAr: 'مستكشف API (قراءة فقط)', labelEn: 'API Explorer (Read-Only)', icon: SearchCode },
      {
        id: 'auto-discovery',
        labelAr: 'الاكتشاف التلقائي',
        labelEn: 'Automatic Discovery',
        icon: Compass,
        countKey: 'discoveredEndpoints',
      },
      { id: 'deployment-center', labelAr: 'مركز النشر (GitHub/Vercel)', labelEn: 'Deployment Center', icon: Rocket },
    ],
  },
  {
    headingAr: 'مصادر البيانات (الفروع والسيارات)',
    headingEn: 'Data Sources (Branches & Cars)',
    items: [
      { id: 'maqam-branches', labelAr: 'فروع المقام', labelEn: 'Al Maqam Branches', icon: Building2, countKey: 'maqamBranches' },
      { id: 'rg-branches', labelAr: 'فروع Rental Gate', labelEn: 'Rental Gate Branches', icon: Building2, countKey: 'rgBranches' },
      { id: 'maqam-cars', labelAr: 'سيارات المقام', labelEn: 'Al Maqam Cars', icon: CarFront, countKey: 'maqamCars' },
      { id: 'rg-cars', labelAr: 'سيارات Rental Gate', labelEn: 'Rental Gate Cars', icon: CarFront, countKey: 'rgCars' },
    ],
  },
  {
    headingAr: 'المطابقة ومقارنة المخزون',
    headingEn: 'Matching & Comparison',
    items: [
      { id: 'branch-mapping', labelAr: 'مطابقة الفروع', labelEn: 'Branch Mapping', icon: Link2 },
      { id: 'car-mapping', labelAr: 'مطابقة السيارات', labelEn: 'Car Mapping', icon: Link2 },
      { id: 'inventory-comparison', labelAr: 'مقارنة المخزون', labelEn: 'Inventory Comparison', icon: GitCompareArrows },
    ],
  },
  {
    headingAr: 'المزامنة والسجل والاستعادة',
    headingEn: 'Sync Preview & Rollback',
    items: [
      { id: 'sync-preview', labelAr: 'معاينة التغييرات', labelEn: 'Sync Preview', icon: Eye },
      { id: 'sync-history', labelAr: 'سجل المزامنات والاستعادة', labelEn: 'Sync History & Rollback', icon: History },
    ],
  },
  {
    headingAr: 'الصحة والمصادقة والتشخيص',
    headingEn: 'Health, Auth & Diagnostics',
    items: [
      { id: 'api-health', labelAr: 'صحة API والجدولة', labelEn: 'API Health & Cron', icon: Activity },
      { id: 'auth-settings', labelAr: 'إعدادات المصادقة', labelEn: 'Auth Settings', icon: KeyRound },
      { id: 'error-logs', labelAr: 'سجل الأخطاء', labelEn: 'Error Logs', icon: AlertOctagon, countKey: 'errors' },
      { id: 'dev-diagnostics', labelAr: 'تشخيص المطورين والإضافة', labelEn: 'Developer Diagnostics', icon: Wrench },
    ],
  },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  user,
  storageMode,
  lang,
  counts,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const isEn = lang === 'en';
  const navContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
        <div>
          <div className="text-sm font-bold tracking-tight text-white">
            {isEn ? 'Al Maqam ↔ Rental Gate' : 'تكامل المقام ↔ Rental Gate'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Zero-Config Inventory Sync Platform
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label={isEn ? 'Close menu' : 'إغلاق القائمة'}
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
          <span>{storageMode === 'supabase' ? 'Supabase RLS' : isEn ? 'Local / Vercel Ready' : 'بيئة محلية / Vercel'}</span>
          <span className="font-mono text-teal-400">Cron 15m</span>
        </div>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3" aria-label={isEn ? '19 Platform Sections' : 'أقسام النظام التسعة عشر'}>
        {NAV_GROUPS.map((group) => (
          <div key={group.headingEn}>
            <div className="px-3 pb-1.5 text-[11px] font-semibold text-slate-500">
              {isEn ? group.headingEn : group.headingAr}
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
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                      isEn ? 'text-left' : 'text-right'
                    } ${
                      active
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{isEn ? item.labelEn : item.labelAr}</span>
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
        <div>Vercel Auto-Deploy + Supabase RLS</div>
        <div className="mt-0.5 text-slate-500">
          {isEn ? 'AES-256-GCM Server-Only Credentials' : 'تشفير AES-256-GCM معزول على الخادم'}
        </div>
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
          aria-label={isEn ? 'Main Navigation' : 'القائمة الرئيسية'}
        >
          <div className="w-[280px] max-w-[85vw] shrink-0 shadow-xl">{navContent}</div>
          <button
            type="button"
            aria-label={isEn ? 'Close backdrop' : 'إغلاق الخلفية'}
            onClick={onCloseMobile}
            className="flex-1 bg-slate-950/50"
          />
        </div>
      )}
    </>
  );
}


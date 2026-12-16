'use client';

import {
  LayoutDashboard,
  Monitor,
  Building2,
  CarFront,
  Eye,
  FileSpreadsheet,
  UserCog,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AccountUser } from '@/lib/serverStore';

export type NavTab =
  | 'dashboard'
  | 'devices'
  | 'branches'
  | 'cars'
  | 'dryrun'
  | 'reports'
  | 'account'
  | 'tests';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  user: AccountUser;
  storageMode: 'supabase' | 'local';
  activeDevicesCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
  { id: 'devices', label: 'الأجهزة المتصلة (Chrome)', icon: Monitor },
  { id: 'branches', label: 'مطابقة الفروع', icon: Building2 },
  { id: 'cars', label: 'إدارة أسماء ومطابقة السيارات', icon: CarFront },
  { id: 'dryrun', label: 'وضع المعاينة (Dry Run)', icon: Eye },
  { id: 'reports', label: 'التقارير والسجل', icon: FileSpreadsheet },
  { id: 'account', label: 'إعدادات الحساب وAPI', icon: UserCog },
  { id: 'tests', label: 'النشر والاختبارات وZIP', icon: ShieldCheck },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  user,
  storageMode,
  activeDevicesCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-5">
        <div>
          <div className="text-base font-bold tracking-tight text-white">
            مزامنة المقام مع Rental Gate
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Maqam – Rental Gate Inventory Sync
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

      {/* Account & Cloud Status Strip (Zero Pills, Clean Structural Metadata) */}
      <div className="border-b border-slate-800 px-5 py-3.5 text-xs">
        <div className="font-semibold text-white truncate">{user.displayName}</div>
        <div className="mt-0.5 font-mono text-slate-400 truncate" dir="ltr">
          {user.email}
        </div>
        <div className="mt-2 flex items-center justify-between text-slate-400">
          <span>
            {storageMode === 'supabase' ? 'Supabase RLS' : 'وضع المعاينة'}
          </span>
          <span className="font-mono tabular-nums text-teal-400">
            {activeDevicesCount} جهاز متصل
          </span>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="أقسام النظام">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-right text-sm font-medium transition-colors ${
                active
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 px-5 py-4 text-xs text-slate-400">
        <div>لوحة تحكم Vercel + إضافة Chrome MV3</div>
        <div className="mt-1 text-slate-500">التوكنات محلية داخل Chrome فقط</div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-[272px] shrink-0 lg:block">{navContent}</aside>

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

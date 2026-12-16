import {
  LayoutDashboard,
  KeyRound,
  Building2,
  CarFront,
  Eye,
  FileSpreadsheet,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { OperationMode } from '../core/types';

export type NavTab =
  | 'dashboard'
  | 'tokens'
  | 'branches'
  | 'cars'
  | 'dryrun'
  | 'reports'
  | 'tests';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  mode: OperationMode;
  onChangeMode: (mode: OperationMode) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
  { id: 'tokens', label: 'إعداد التوكنات وAPI', icon: KeyRound },
  { id: 'branches', label: 'مطابقة الفروع', icon: Building2 },
  { id: 'cars', label: 'إدارة أسماء ومطابقة السيارات', icon: CarFront },
  { id: 'dryrun', label: 'وضع المعاينة (Dry Run)', icon: Eye },
  { id: 'reports', label: 'التقارير والسجل', icon: FileSpreadsheet },
  { id: 'tests', label: 'الاختبارات وتثبيت الإضافة', icon: ShieldCheck },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  mode,
  onChangeMode,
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

      {/* Mode Switcher: Safe Sandbox vs Live HTTPS */}
      <div className="border-b border-slate-800 px-4 py-4">
        <div className="mb-2 text-xs text-slate-400">بيئة التشغيل الحالية</div>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-950 p-1" role="group" aria-label="اختيار بيئة التشغيل">
          <button
            type="button"
            onClick={() => onChangeMode('sandbox')}
            className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'sandbox'
                ? 'bg-teal-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            تجربة محلية آمنة
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('live')}
            className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'live'
                ? 'bg-teal-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            اتصال حقيقي HTTPS
          </button>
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
        <div>إضافة Google Chrome (Manifest V3)</div>
        <div className="mt-1 text-slate-500">تخزين محلي فقط · بدون خوادم خارجية</div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden w-[272px] shrink-0 lg:block">{navContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="القائمة الرئيسية">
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

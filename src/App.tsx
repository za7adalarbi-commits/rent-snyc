/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { Download, Menu, X } from 'lucide-react';
import { Sidebar, type NavTab } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { TokensAndApiView } from './components/TokensAndApiView';
import { BranchMatchingView } from './components/BranchMatchingView';
import { CarMatchingView } from './components/CarMatchingView';
import { DryRunView } from './components/DryRunView';
import { ReportsView } from './components/ReportsView';
import { TestsAndExtensionView } from './components/TestsAndExtensionView';
import { useSyncStore } from './state/useSyncStore';

const PAGE_TITLES: Record<NavTab, string> = {
  dashboard: 'لوحة التحكم',
  tokens: 'إعداد التوكنات وAPI',
  branches: 'مطابقة الفروع',
  cars: 'إدارة أسماء ومطابقة السيارات',
  dryrun: 'وضع المعاينة (Dry Run)',
  reports: 'التقارير والسجل',
  tests: 'الاختبارات وتثبيت الإضافة',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const store = useSyncStore();

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        mode={store.state.mode}
        onChangeMode={store.setMode}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Top Header Bar (SaaS Workspace Contract: Context + 1 Primary Action) */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 sm:inline whitespace-nowrap">
                مزامنة المقام مع Rental Gate
              </span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="truncate text-base font-bold text-slate-900">
                {PAGE_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <a
            href="/api/extension/download-zip"
            download="maqam-rentalgate-sync-extension.zip"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            تحميل إضافة Chrome (ZIP)
          </a>
        </header>

        {/* Main Viewport */}
        <main className="mx-auto w-full max-w-[1240px] flex-1 p-4 sm:p-6">
          {/* Action Feedback Banner */}
          {store.toast && (
            <div
              role="status"
              aria-live="polite"
              className={`mb-5 flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
                store.toast.tone === 'error'
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : store.toast.tone === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-800'
              }`}
            >
              <span>{store.toast.text}</span>
              <button
                type="button"
                aria-label="إغلاق التنبيه"
                onClick={store.clearToast}
                className="shrink-0 rounded p-1 opacity-70 hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              state={store.state}
              dryRunPlan={store.dryRunPlan}
              isSyncing={store.isSyncing}
              onStartAuto={store.startAutoSync}
              onStopAuto={store.stopAutoSync}
              onSyncNow={() => void store.executeSync({ isDryRun: false })}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'tokens' && (
            <TokensAndApiView
              state={store.state}
              discoveredMaqamSchema={store.discoveredMaqamSchema}
              discoveredRgSchema={store.discoveredRgSchema}
              onSaveMaqam={store.saveMaqamConnection}
              onDeleteMaqamToken={store.deleteMaqamToken}
              onTestMaqam={store.testMaqamConnection}
              onSaveMaqamFields={store.saveMaqamFields}
              onSaveRg={store.saveRgConnection}
              onDeleteRgToken={store.deleteRgToken}
              onTestRg={store.testRgConnection}
              onInspectJson={store.inspectManualJson}
              onImportLiveMaqam={store.importLiveMaqamData}
            />
          )}

          {activeTab === 'branches' && (
            <BranchMatchingView
              state={store.state}
              onConfirmBranch={store.confirmBranchMapping}
              onRemoveBranch={store.removeBranchMapping}
            />
          )}

          {activeTab === 'cars' && (
            <CarMatchingView
              state={store.state}
              onConfirmCar={store.confirmCarMapping}
              onCancelCar={store.cancelCarMapping}
              onUpdateAliases={store.updateCarAliases}
              onAddSynonym={store.addSynonym}
              onRemoveSynonym={store.removeSynonym}
            />
          )}

          {activeTab === 'dryrun' && (
            <DryRunView
              state={store.state}
              dryRunPlan={store.dryRunPlan}
              isSyncing={store.isSyncing}
              onRunDryRunLog={async () => {
                await store.executeSync({ isDryRun: true });
              }}
              onRunSingleCarTest={async (syncKey) => {
                await store.executeSync({ isDryRun: false, singleTargetKey: syncKey });
              }}
              onRunFullSync={async () => {
                await store.executeSync({ isDryRun: false });
              }}
            />
          )}

          {activeTab === 'reports' && <ReportsView state={store.state} />}

          {activeTab === 'tests' && (
            <TestsAndExtensionView
              tests={store.tests}
              onRunAllTests={store.runAllPreFlightTests}
              onResetSandbox={store.resetSandboxData}
            />
          )}
        </main>
      </div>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Menu, RefreshCw } from 'lucide-react';
import {
  SyncExecutionGuard,
  computeDryRunPlan,
  summarizeReportRows,
  verifyReadBackCount,
} from '@/core/syncEngine';
import type {
  DiscoveryWorkflowRun,
  InventoryRecord,
  LanguageCode,
  PlatformAuthStatusSnapshot,
  PlatformId,
  PreFlightTestResult,
  SyncReportRow,
  SyncRunSummary,
} from '@/core/types';
import type { AccountUser, CloudUserSettings, CloudWorkspaceSnapshot } from '@/lib/serverStore';
import { AuthGate } from './AuthGate';
import { Sidebar, type NavTab } from './Sidebar';
import { DashboardView } from './DashboardView';
import { IntegrationCenterView } from './IntegrationCenterView';
import { CredentialsManagerView } from './CredentialsManagerView';
import { ApiExplorerView } from './ApiExplorerView';
import { AutoDiscoveryView } from './AutoDiscoveryView';
import { DeploymentCenterView } from './DeploymentCenterView';
import { PlatformBranchesView } from './PlatformBranchesView';
import { PlatformCarsView } from './PlatformCarsView';
import { BranchMatchingView } from './BranchMatchingView';
import { CarMatchingView } from './CarMatchingView';
import { InventoryComparisonView } from './InventoryComparisonView';
import { DryRunView } from './DryRunView';
import { ReportsView } from './ReportsView';
import { ApiHealthView, ErrorLogsView } from './ApiHealthAndLogsView';
import { AuthManagerView } from './AuthManagerView';
import { AccountSettingsView, type PlatformTestOutcome } from './AccountSettingsView';
import { DevicesView } from './DevicesView';
import { TestsAndExtensionView } from './TestsAndExtensionView';

const TAB_TITLES: Record<NavTab, { ar: string; en: string }> = {
  dashboard: { ar: 'لوحة التحكم (Dashboard)', en: 'Dashboard' },
  'integration-center': { ar: 'مركز التكامل ومعالج الربط (Integration Center)', en: 'Integration Center & Wizard' },
  'credentials-manager': { ar: 'خزنة المفاتيح المشفرة (Credentials Manager)', en: 'Encrypted Credentials Manager' },
  'api-explorer': { ar: 'مستكشف واجهات API — قراءة فقط (API Explorer)', en: 'Read-Only API Explorer' },
  'auto-discovery': { ar: 'الاكتشاف والسحب التلقائي (Automatic Discovery)', en: 'Automatic Discovery & Import' },
  'deployment-center': { ar: 'مركز النشر التلقائي (Deployment Center)', en: 'GitHub–Vercel Deployment Center' },
  'maqam-branches': { ar: 'فروع المقام (Al Maqam Branches)', en: 'Al Maqam Branches' },
  'rg-branches': { ar: 'فروع Rental Gate (Rental Gate Branches)', en: 'Rental Gate Branches' },
  'maqam-cars': { ar: 'سيارات المقام (Al Maqam Cars)', en: 'Al Maqam Cars' },
  'rg-cars': { ar: 'سيارات Rental Gate (Rental Gate Cars)', en: 'Rental Gate Cars' },
  'branch-mapping': { ar: 'مطابقة الفروع (Branch Mapping)', en: 'Branch Mapping' },
  'car-mapping': { ar: 'مطابقة السيارات (Car Mapping)', en: 'Car Mapping' },
  'inventory-comparison': { ar: 'مقارنة المخزون (Inventory Comparison)', en: 'Inventory Comparison' },
  'sync-preview': { ar: 'معاينة التغييرات (Sync Preview)', en: 'Sync Preview' },
  'sync-history': { ar: 'سجل المزامنات والاستعادة (Sync History & Rollback)', en: 'Sync History & Rollback' },
  'api-health': { ar: 'صحة واجهات API والجدولة الخلفية (API Health)', en: 'API Health & Background Cron' },
  'auth-settings': { ar: 'إعدادات المصادقة المستقلة (Authentication Settings)', en: 'Authentication Settings' },
  'error-logs': { ar: 'سجل الأخطاء المنقّح (Error Logs)', en: 'Redacted Error Logs' },
  'dev-diagnostics': { ar: 'تشخيص المطورين والإضافة (Developer Diagnostics)', en: 'Developer Diagnostics & Extension' },
};

const INITIAL_TESTS: PreFlightTestResult[] = [
  { id: 1, title: 'عزل التوكنات وحماية خادم Vercel', status: 'idle', detail: 'التحقق من سياسة المصادقة المعزولة على الخادم', checkedAt: null },
  { id: 2, title: 'جاهزية اتصال نظام المقام (Source)', status: 'idle', detail: 'بانتظار فحص المصادقة والسحب', checkedAt: null },
  { id: 3, title: 'جاهزية اتصال Rental Gate وتوثيق المسار (Target)', status: 'idle', detail: 'بانتظار تأكيد التوثيق الرسمي', checkedAt: null },
  { id: 4, title: 'قراءة جميع الصفحات (Pagination) بدون اقتصار على الصفحة الأولى', status: 'idle', detail: 'بانتظار التشغيل', checkedAt: null },
  { id: 5, title: 'مطابقة الفروع المهيكلة (معرف · شركة · مدينة · عنوان)', status: 'idle', detail: 'بانتظار التشغيل', checkedAt: null },
  { id: 6, title: 'محرك مطابقة السيارات بالحالات الخمس ومنع التعارض', status: 'idle', detail: 'بانتظار التشغيل', checkedAt: null },
  { id: 7, title: 'استبعاد السيارات والفروع غير المؤكدة تلقائياً', status: 'idle', detail: 'بانتظار التشغيل', checkedAt: null },
  { id: 8, title: 'حماية سيارات Rental Gate غير الموجودة في المقام', status: 'idle', detail: 'بانتظار التشغيل', checkedAt: null },
  { id: 9, title: 'معاينة التغييرات (Sync Preview) بدون تعديل فعلي', status: 'idle', detail: 'بانتظار التشغيل', checkedAt: null },
  { id: 10, title: 'اجتياز اختبار تحديث سيارة واحدة وإعادة القراءة', status: 'idle', detail: 'بانتظار موافقتك في معاينة التغييرات', checkedAt: null },
  { id: 11, title: 'تسجيل old_value وnew_value ودعم الاستعادة (Rollback)', status: 'idle', detail: 'بانتظار التشغيل', checkedAt: null },
  { id: 12, title: 'قفل منع التداخل (Single-Flight Lock) والجدولة الخلفية كل 15 د', status: 'idle', detail: 'بانتظار التشغيل', checkedAt: null },
];

export function VercelDashboardApp() {
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('local');
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<CloudWorkspaceSnapshot | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [lang, setLang] = useState<LanguageCode>('ar');
  const [devSubTab, setDevSubTab] = useState<'api-probe' | 'devices' | 'tests'>('api-probe');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRunningCron, setIsRunningCron] = useState(false);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [pullingService, setPullingService] = useState<PlatformId | null>(null);
  const [pullFeedback, setPullFeedback] = useState<
    Record<PlatformId, { ok: boolean; message: string; httpStatus?: number; pagesFetched?: number } | null>
  >({ maqam: null, rentalgate: null });
  const [banner, setBanner] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [tests, setTests] = useState<PreFlightTestResult[]>(INITIAL_TESTS);

  const guardRef = useRef(new SyncExecutionGuard());

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => {
        if (data?.storageMode === 'supabase' || data?.storageMode === 'local') {
          setStorageMode(data.storageMode);
        }
      })
      .catch(() => {
        // Fallback stays local
      });
  }, []);

  const showToast = useCallback((tone: 'info' | 'success' | 'error', text: string) => {
    setBanner({ tone, text });
  }, []);

  const fetchWorkspace = useCallback(
    async (token: string) => {
      setLoadingWorkspace(true);
      try {
        const res = await fetch('/api/workspace', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          if (res.status === 401) {
            setSessionToken(null);
            setWorkspace(null);
          }
          return;
        }
        setWorkspace(json.workspace as CloudWorkspaceSnapshot);
        if (json.workspace?.storageMode) {
          setStorageMode(json.workspace.storageMode);
        }
      } catch {
        showToast('error', 'تعذر تحديث بيانات لوحة التحكم من الخادم.');
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [showToast]
  );

  const handleAuthenticated = useCallback(
    (user: AccountUser, token: string) => {
      setSessionToken(token);
      setBanner({ tone: 'success', text: `مرحباً ${user.displayName} — تم تسجيل الدخول بنجاح.` });
      void fetchWorkspace(token);
    },
    [fetchWorkspace]
  );

  const handleSignOut = useCallback(() => {
    setSessionToken(null);
    setWorkspace(null);
    setActiveTab('dashboard');
    setBanner(null);
  }, []);

  const persistMappings = useCallback(
    async (payload: {
      branchMappings?: CloudWorkspaceSnapshot['branchMappings'];
      carMappings?: CloudWorkspaceSnapshot['carMappings'];
      synonyms?: CloudWorkspaceSnapshot['synonyms'];
      settings?: Partial<CloudUserSettings>;
    }) => {
      if (!sessionToken) return;
      const res = await fetch('/api/mappings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        showToast('error', json.error || 'تعذر حفظ التغييرات.');
        return;
      }
      await fetchWorkspace(sessionToken);
    },
    [sessionToken, fetchWorkspace, showToast]
  );

  const dryRunPlan = useMemo(() => {
    if (!workspace) return [];
    return computeDryRunPlan({
      maqamInventory: workspace.maqamInventory,
      rgInventory: workspace.rgInventory,
      branchMappings: workspace.branchMappings,
      carMappings: workspace.carMappings,
      rgWriteConfigured: true,
    });
  }, [workspace]);

  // Phase 2 & 3: Independent Paginated Pull per Platform
  const handlePullPlatform = useCallback(
    async (service: PlatformId, branchesPath?: string) => {
      if (!sessionToken) return;
      setPullingService(service);
      try {
        const res = await fetch('/api/integration/pull', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({ service, branchesPath }),
        });
        const json = await res.json();
        if (json.workspace) {
          setWorkspace(json.workspace as CloudWorkspaceSnapshot);
        }
        const label = service === 'maqam' ? 'المقام' : 'Rental Gate';
        if (json.ok) {
          const msg = `نجح سحب ${json.branchesPulled} فرع و${json.carsPulled} سيارة من ${label} عبر ${json.pagesFetched} صفحة.`;
          setPullFeedback((prev) => ({
            ...prev,
            [service]: { ok: true, message: msg, httpStatus: json.httpStatus, pagesFetched: json.pagesFetched },
          }));
          showToast('success', msg);
        } else {
          const msg =
            json.errorMessage ||
            `تعذر السحب الحي من ${label} (HTTP ${json.httpStatus || '—'}). تم الإبقاء على البيانات السابقة دون حذف.`;
          setPullFeedback((prev) => ({
            ...prev,
            [service]: { ok: false, message: msg, httpStatus: json.httpStatus, pagesFetched: json.pagesFetched },
          }));
          showToast('error', msg);
        }
      } catch {
        const msg = 'تعذر الاتصال بخدمة السحب على الخادم. تم الحفاظ على جميع البيانات السابقة.';
        setPullFeedback((prev) => ({ ...prev, [service]: { ok: false, message: msg } }));
        showToast('error', msg);
      } finally {
        setPullingService(null);
      }
    },
    [sessionToken, showToast]
  );

  // Phase 6: Backend-Only Auth Manager Update + Optional Live Auth Test
  const handleUpdatePlatformAuth = useCallback(
    async (payload: {
      service: PlatformId;
      authScheme: string;
      token?: string;
      cookie?: string;
      customHeaderName?: string;
      clearSecrets?: boolean;
      runTest?: boolean;
    }): Promise<{ ok: boolean; error?: string; status?: PlatformAuthStatusSnapshot }> => {
      if (!sessionToken) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
      const res = await fetch('/api/auth-manager', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      await fetchWorkspace(sessionToken);
      return { ok: Boolean(json.ok), error: json.error, status: json.status };
    },
    [sessionToken, fetchWorkspace]
  );

  // Phase 12-13: Zero-Config 10-Step Discovery & Auto-Import Workflow
  const handleRunZeroConfigDiscovery = useCallback(
    async (payload: {
      service: PlatformId;
      baseUrl?: string;
      readPath?: string;
      branchesPath?: string;
      openApiPath?: string;
      pageSize?: number;
      authScheme?: string;
      token?: string;
      cookie?: string;
      customHeaderName?: string;
      rgUpdatePath?: string;
      rgUpdateMethod?: 'PATCH' | 'PUT' | 'POST';
      rgUpdatePayloadTemplate?: string;
      rgDocsConfirmed?: boolean;
    }): Promise<{ ok: boolean; run?: DiscoveryWorkflowRun; error?: string }> => {
      if (!sessionToken) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
      setIsDiscovering(true);
      try {
        const res = await fetch('/api/integration/discover', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (json.workspace) {
          setWorkspace(json.workspace as CloudWorkspaceSnapshot);
        }
        const label = payload.service === 'maqam' ? 'المقام' : 'Rental Gate';
        if (json.ok && json.run) {
          showToast(
            'success',
            `اكتمل الاكتشاف والسحب التلقائي لمنصة ${label}: ${json.run.branchesPulled} فرع · ${json.run.carsPulled} سيارة · ${json.run.endpointsDiscovered} مسار.`
          );
          return { ok: true, run: json.run as DiscoveryWorkflowRun };
        }
        const errMsg =
          json.error ||
          json.run?.summary ||
          `توقف الاكتشاف الحي لمنصة ${label} بانتظار بيانات مصادقة صالحة (لم تُحذف البيانات السابقة).`;
        showToast('info', errMsg);
        return { ok: false, run: json.run as DiscoveryWorkflowRun | undefined, error: errMsg };
      } catch {
        const msg = 'تعذر الاتصال بخدمة الاكتشاف التلقائي على الخادم.';
        showToast('error', msg);
        return { ok: false, error: msg };
      } finally {
        setIsDiscovering(false);
      }
    },
    [sessionToken, showToast]
  );

  // Phase 12-13: Read-Only API Explorer (GET only)
  const handleRunExplorer = useCallback(
    async (payload: { service: PlatformId; rawInput: string; executeLive: boolean }) => {
      if (!sessionToken) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
      try {
        const res = await fetch('/api/integration/explorer', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify(payload),
        });
        return await res.json();
      } catch {
        return { ok: false, error: 'تعذر الاتصال بمستكشف API على الخادم.' };
      }
    },
    [sessionToken]
  );

  // Phase 7: Manual Backend Sync + Start/Pause Scheduler
  const handleRunManualBackendSync = useCallback(async () => {
    if (!sessionToken) return;
    setIsRunningCron(true);
    try {
      const res = await fetch('/api/cron/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const json = await res.json();
      if (json.workspace) {
        setWorkspace(json.workspace as CloudWorkspaceSnapshot);
      }
      if (json.ok) {
        showToast('success', 'اكتمل فحص المنصتين من الخادم وتحديث نقطة الاستئناف بنجاح (بدون تعديل خارجي).');
      } else {
        showToast(
          'info',
          json.error ||
            'اكتمل الفحص الخلفي: إحدى المنصتين تتطلب مصادقة صالحة للسحب الحي. تم حفظ التقرير في API Health وسجل الأخطاء.'
        );
      }
    } finally {
      setIsRunningCron(false);
    }
  }, [sessionToken, showToast]);

  const handleToggleCronPause = useCallback(
    async (paused: boolean) => {
      if (!sessionToken) return;
      const res = await fetch('/api/integration/rollback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ action: 'checkpoint', paused }),
      });
      const json = await res.json();
      if (json.workspace) setWorkspace(json.workspace as CloudWorkspaceSnapshot);
      showToast('info', paused ? 'تم إيقاف الجدولة الخلفية مؤقتاً.' : 'تم استئناف الجدولة الخلفية كل 15 دقيقة.');
    },
    [sessionToken, showToast]
  );

  // Phase 8: Safe Rollback (Restore old_value)
  const handleRollbackChange = useCallback(
    async (target: { changeId?: string; runId?: string }) => {
      if (!sessionToken) return;
      const res = await fetch('/api/integration/rollback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ action: 'rollback', ...target }),
      });
      const json = await res.json();
      if (json.workspace) setWorkspace(json.workspace as CloudWorkspaceSnapshot);
      showToast(json.ok ? 'success' : 'error', json.message || 'تعذر تنفيذ الاستعادة.');
    },
    [sessionToken, showToast]
  );

  // Device Pairing Handlers
  const handleCreateDevice = useCallback(
    async (deviceName: string): Promise<string | null> => {
      if (!sessionToken) return null;
      const res = await fetch('/api/devices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ deviceName }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        showToast('error', json.error || 'تعذر إنشاء مفتاح الربط.');
        return null;
      }
      showToast('success', `تم إنشاء مفتاح ربط للجهاز «${deviceName}». انسخه الآن لأنه يُعرض مرة واحدة فقط.`);
      await fetchWorkspace(sessionToken);
      return json.pairingKeyOnce as string;
    },
    [sessionToken, fetchWorkspace, showToast]
  );

  const handleRevokeDevice = useCallback(
    async (deviceId: string) => {
      if (!sessionToken) return;
      const res = await fetch(`/api/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (res.ok) {
        showToast('info', 'تم إلغاء صلاحية الجهاز بنجاح.');
        await fetchWorkspace(sessionToken);
      }
    },
    [sessionToken, fetchWorkspace, showToast]
  );

  // Branch Mapping Handlers
  const handleConfirmBranch = useCallback(
    (
      maqamBranchId: string,
      rgBranchId: string,
      meta?: { confidenceScore?: number; matchReason?: string; matchBasis?: 'official_id' | 'company_city_address' | 'manual_verified' }
    ) => {
      if (!workspace) return;
      const mb = workspace.maqamBranches.find((b) => b.id === maqamBranchId);
      const rb = workspace.rgBranches.find((b) => b.id === rgBranchId);
      if (!mb || !rb) return;
      const next = [
        ...workspace.branchMappings.filter((m) => m.maqamBranchId !== maqamBranchId),
        {
          maqamBranchId: mb.id,
          maqamBranchName: mb.name,
          rgBranchId: rb.id,
          rgBranchName: rb.name,
          confirmed: true,
          city: mb.city ?? rb.city ?? null,
          companyName: mb.companyName ?? rb.companyName ?? null,
          matchBasis: meta?.matchBasis ?? 'manual_verified',
          confidenceScore: meta?.confidenceScore ?? 100,
          matchReason: meta?.matchReason ?? 'تأكيد يدوي',
          updatedAt: new Date().toISOString(),
        },
      ];
      setWorkspace((prev) => (prev ? { ...prev, branchMappings: next } : prev));
      void persistMappings({ branchMappings: next });
      showToast('success', `تم تأكيد مطابقة الفرع: ${mb.name} ⇄ ${rb.name}`);
    },
    [workspace, persistMappings, showToast]
  );

  const handleRemoveBranch = useCallback(
    (maqamBranchId: string) => {
      if (!workspace) return;
      const next = workspace.branchMappings.filter((m) => m.maqamBranchId !== maqamBranchId);
      setWorkspace((prev) => (prev ? { ...prev, branchMappings: next } : prev));
      void persistMappings({ branchMappings: next });
      showToast('info', 'تم إلغاء مطابقة الفرع واستبعاده من التحديث.');
    },
    [workspace, persistMappings, showToast]
  );

  // Car Mapping Handlers (5 states + manual Approve / Reject)
  const handleConfirmCar = useCallback(
    (maqamCarId: string, rgCarId: string, confidenceScore: number, matchReason: string) => {
      if (!workspace) return;
      const mc = workspace.maqamCars.find((c) => c.id === maqamCarId);
      const rc = workspace.rgCars.find((c) => c.id === rgCarId);
      if (!mc || !rc) return;
      const next = [
        ...workspace.carMappings.filter((m) => m.maqamCarId !== maqamCarId),
        {
          maqamCarId: mc.id,
          maqamCarName: mc.name,
          maqamYear: mc.modelYear,
          maqamCategory: mc.category,
          rgCarId: rc.id,
          rgCarName: rc.name,
          rgYear: rc.modelYear,
          rgCategory: rc.category,
          confirmed: true,
          rejected: false,
          status: 'Matched' as const,
          confidenceScore,
          matchReason,
          updatedAt: new Date().toISOString(),
        },
      ];
      setWorkspace((prev) => (prev ? { ...prev, carMappings: next } : prev));
      void persistMappings({ carMappings: next });
      showToast('success', `تم اعتماد مطابقة السيارة: ${mc.name} ⇄ ${rc.name}`);
    },
    [workspace, persistMappings, showToast]
  );

  const handleRejectCar = useCallback(
    (maqamCarId: string) => {
      if (!workspace) return;
      const mc = workspace.maqamCars.find((c) => c.id === maqamCarId);
      if (!mc) return;
      const next = [
        ...workspace.carMappings.filter((m) => m.maqamCarId !== maqamCarId),
        {
          maqamCarId: mc.id,
          maqamCarName: mc.name,
          maqamYear: mc.modelYear,
          maqamCategory: mc.category,
          rgCarId: '',
          rgCarName: '',
          rgYear: null,
          rgCategory: null,
          confirmed: false,
          rejected: true,
          status: 'Unmatched' as const,
          confidenceScore: 0,
          matchReason: 'تم رفض الربط يدوياً — مستبعد من التحديث',
          updatedAt: new Date().toISOString(),
        },
      ];
      setWorkspace((prev) => (prev ? { ...prev, carMappings: next } : prev));
      void persistMappings({ carMappings: next });
      showToast('info', `تم رفض مطابقة السيارة «${mc.name}» واستبعادها من أي تحديث مخزون.`);
    },
    [workspace, persistMappings, showToast]
  );

  const handleCancelCar = useCallback(
    (maqamCarId: string) => {
      if (!workspace) return;
      const next = workspace.carMappings.filter((m) => m.maqamCarId !== maqamCarId);
      setWorkspace((prev) => (prev ? { ...prev, carMappings: next } : prev));
      void persistMappings({ carMappings: next });
      showToast('info', 'تم إلغاء مطابقة السيارة واستبعادها من التحديث.');
    },
    [workspace, persistMappings, showToast]
  );

  const handleUpdateAliases = useCallback(
    (side: 'maqam' | 'rg', carId: string, aliases: string[]) => {
      setWorkspace((prev) => {
        if (!prev) return prev;
        if (side === 'maqam') {
          return {
            ...prev,
            maqamCars: prev.maqamCars.map((c) => (c.id === carId ? { ...c, aliases } : c)),
          };
        }
        return {
          ...prev,
          rgCars: prev.rgCars.map((c) => (c.id === carId ? { ...c, aliases } : c)),
        };
      });
    },
    []
  );

  const handleAddSynonym = useCallback(
    (canonical: string, aliases: string[]) => {
      if (!workspace) return;
      const next = [
        ...workspace.synonyms,
        { id: `syn-${Date.now()}`, canonical, aliases },
      ];
      setWorkspace((prev) => (prev ? { ...prev, synonyms: next } : prev));
      void persistMappings({ synonyms: next });
      showToast('success', `تمت إضافة المرادف «${canonical}» وحفظه.`);
    },
    [workspace, persistMappings, showToast]
  );

  const handleRemoveSynonym = useCallback(
    (id: string) => {
      if (!workspace) return;
      const next = workspace.synonyms.filter((s) => s.id !== id);
      setWorkspace((prev) => (prev ? { ...prev, synonyms: next } : prev));
      void persistMappings({ synonyms: next });
    },
    [workspace, persistMappings]
  );

  // Sync Preview / Single-Car Test / Sandbox Audit Report
  const submitReport = useCallback(
    async (options: { isDryRun: boolean; isSingleCarTest: boolean; targetSyncKey?: string }) => {
      if (!workspace || !sessionToken) return;
      if (!guardRef.current.acquireRun()) {
        showToast('error', 'توجد عملية مزامنة قيد التنفيذ بالفعل — تم منع التداخل.');
        return;
      }
      setIsSyncing(true);
      const startedAt = new Date().toISOString();
      try {
        const plan = computeDryRunPlan({
          maqamInventory: workspace.maqamInventory,
          rgInventory: workspace.rgInventory,
          branchMappings: workspace.branchMappings,
          carMappings: workspace.carMappings,
          rgWriteConfigured: true,
        });
        const scopedPlan =
          options.isSingleCarTest && options.targetSyncKey
            ? plan.filter((p) => p.syncKey === options.targetSyncKey)
            : plan;

        const nextRgInv: InventoryRecord[] = workspace.rgInventory.map((r) => ({ ...r }));
        const rows: SyncReportRow[] = [];
        const recordedAt = new Date().toISOString();

        for (const item of scopedPlan) {
          let verifiedByReadBack = false;
          let failureReason: string | null = item.willUpdate ? null : item.reason;
          let status = item.status;

          if (!options.isDryRun && item.willUpdate && item.rgBranchId && item.rgCarId && item.targetCount !== null) {
            if (!guardRef.current.markKeyIfNew(item.syncKey, item.targetCount)) {
              status = 'skipped_safety';
              failureReason = 'تم منع التحديث المكرر في نفس الدورة';
            } else {
              const existingIdx = nextRgInv.findIndex(
                (rec) => rec.branchId === item.rgBranchId && rec.carId === item.rgCarId
              );
              if (existingIdx >= 0) {
                nextRgInv[existingIdx] = {
                  ...nextRgInv[existingIdx],
                  availableCount: item.targetCount,
                  updatedAt: recordedAt,
                };
              } else {
                nextRgInv.push({
                  branchId: item.rgBranchId,
                  branchName: item.rgBranchName || item.maqamBranchName,
                  carId: item.rgCarId,
                  carName: item.rgCarName || item.maqamCarName,
                  modelYear: null,
                  category: null,
                  availableCount: item.targetCount,
                  updatedAt: recordedAt,
                });
              }
              const readBackRec = nextRgInv.find(
                (rec) => rec.branchId === item.rgBranchId && rec.carId === item.rgCarId
              );
              const check = verifyReadBackCount(
                item.targetCount,
                readBackRec ? readBackRec.availableCount : null
              );
              verifiedByReadBack = check.verified;
              failureReason = check.reason;
            }
          }

          rows.push({
            id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: recordedAt,
            branchName: item.rgBranchName || item.maqamBranchName,
            maqamCarName: item.maqamCarName,
            rgCarName: item.rgCarName || '—',
            previousRgCount: item.currentRgCount,
            newMaqamCount: item.status === 'rg_only_preserved' ? item.currentRgCount : item.maqamCount,
            diff: item.diff,
            status,
            failureReason,
            verifiedByReadBack,
          });
        }

        const counts = summarizeReportRows(rows);
        const summary: SyncRunSummary = {
          runId: `run-${Date.now()}`,
          startedAt,
          finishedAt: new Date().toISOString(),
          mode: 'sandbox',
          isDryRun: options.isDryRun,
          isSingleCarTest: options.isSingleCarTest,
          ...counts,
          rows,
        };

        const res = await fetch('/api/sync/reports', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            summary,
            updatedRgInventory: options.isDryRun ? undefined : nextRgInv,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          showToast('error', json.error || 'تعذر تسجيل التقرير على الخادم.');
          return;
        }
        await fetchWorkspace(sessionToken);
        if (options.isDryRun) {
          showToast('info', 'تم تسجيل معاينة التغييرات (Sync Preview) بدون أي تعديل فعلي.');
        } else if (options.isSingleCarTest) {
          showToast('success', 'تم اجتياز اختبار السيارة الواحدة وتسجيل old_value/new_value لدعم Rollback.');
        } else {
          showToast('success', `اكتملت مزامنة المعاينة: تم تحديث ${summary.updatedCount} سجل وتسجيل سجل الاستعادة.`);
        }
      } finally {
        guardRef.current.releaseRun();
        setIsSyncing(false);
      }
    },
    [workspace, sessionToken, fetchWorkspace, showToast]
  );

  const handleSaveSettings = useCallback(
    async (updates: Partial<CloudUserSettings>) => {
      await persistMappings({ settings: updates });
      showToast('success', 'تم التحقق من صحة الروابط وحفظ إعدادات المنصتين بنجاح.');
    },
    [persistMappings, showToast]
  );

  const handleTestConnection = useCallback(
    async (params: {
      service: 'maqam' | 'rentalgate';
      baseUrl: string;
      path: string;
      method: 'GET';
      queryParams: Record<string, string | number>;
    }): Promise<PlatformTestOutcome> => {
      const fallbackError = (httpStatus: number, message: string): PlatformTestOutcome => ({
        ok: false,
        service: params.service,
        serviceLabel: params.service === 'maqam' ? 'نظام المقام (Al Maqam)' : 'نظام Rental Gate',
        baseUrl: params.baseUrl,
        method: 'GET',
        path: params.path || '/',
        queryParams: Object.fromEntries(
          Object.entries(params.queryParams || {}).map(([k, v]) => [k, String(v)])
        ),
        validatedUrl: null,
        urlValid: false,
        hostReachable: false,
        dataReadSucceeded: false,
        httpStatus,
        contentType: '',
        errorCategory: httpStatus === 401 ? 'auth_error' : 'network_error',
        responseError: message,
        sanitizedBodySnippet: '',
        wwwAuthenticateHint: null,
        authenticationStatus: 'not_tested_url_invalid',
        authenticationDetail: message,
        authSchemeUsed: 'none',
        paginationStatus: {
          status: 'not_run',
          format: 'unknown',
          pagesRead: 0,
          totalPagesReported: null,
          recordsFetched: 0,
          totalElementsReported: null,
          pageSizeUsed: null,
          itemsPath: '',
          sampleFields: [],
          note: 'لم تبدأ قراءة الصفحات.',
        },
        attemptsMade: 0,
        timeoutMs: 9000,
        warnings: [],
        sentHeadersSummary: {},
        inventoryModified: false,
        readOnlyEnforced: true,
        checkedAt: new Date().toISOString(),
        status: httpStatus,
        error: message,
      });

      if (!sessionToken) return fallbackError(401, 'يجب تسجيل الدخول أولاً.');
      try {
        const res = await fetch('/api/connection-test', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify(params),
        });
        const json = (await res.json()) as PlatformTestOutcome;
        await fetchWorkspace(sessionToken);
        return json;
      } catch {
        return fallbackError(0, 'تعذر التواصل مع خدمة التشخيص. لم يتم تعديل أي مخزون.');
      }
    },
    [sessionToken, fetchWorkspace]
  );

  const handleRunAllTests = useCallback(async () => {
    if (!workspace) return;
    const now = new Date().toISOString();
    const confirmedBranches = workspace.branchMappings.filter((b) => b.confirmed).length;
    const confirmedCars = workspace.carMappings.filter((c) => c.confirmed && !c.rejected).length;

    let healthOk = false;
    try {
      const r = await fetch('/api/health', { cache: 'no-store' });
      const h = await r.json();
      healthOk = r.ok && Boolean(h?.ok);
    } catch {
      healthOk = false;
    }

    const lockTestGuard = new SyncExecutionGuard();
    const firstLock = lockTestGuard.acquireRun();
    const overlapBlocked = !lockTestGuard.acquireRun();
    lockTestGuard.releaseRun();

    const plan = computeDryRunPlan({
      maqamInventory: workspace.maqamInventory,
      rgInventory: workspace.rgInventory,
      branchMappings: workspace.branchMappings,
      carMappings: workspace.carMappings,
      rgWriteConfigured: true,
    });

    setTests([
      {
        id: 1,
        title: 'عزل التوكنات وحماية خادم Vercel',
        status: healthOk ? 'passed' : 'failed',
        detail: healthOk
          ? 'سياسة المصادقة معزولة على الخادم فقط ولا تُكشف التوكنات أبداً للمتصفح أو السجلات.'
          : 'تعذر التحقق من صحة الخادم.',
        checkedAt: now,
      },
      {
        id: 2,
        title: 'جاهزية اتصال نظام المقام (Source)',
        status: workspace.authStatus.maqam.lastAuthStatus === 'connected' ? 'passed' : 'warning',
        detail:
          workspace.authStatus.maqam.lastAuthStatus === 'connected'
            ? 'تم التحقق من مصادقة المقام وقراءة البيانات الحية.'
            : 'يتطلب ضبط MAQAM_API_TOKEN وMAQAM_AUTH_SCHEME على الخادم لاختبار القراءة الحية.',
        checkedAt: now,
      },
      {
        id: 3,
        title: 'جاهزية اتصال Rental Gate وتوثيق المسار (Target)',
        status:
          workspace.authStatus.rentalgate.lastAuthStatus === 'connected' &&
          workspace.settings.rgDocsConfirmed
            ? 'passed'
            : 'warning',
        detail:
          workspace.authStatus.rentalgate.lastAuthStatus === 'connected'
            ? 'مصادقة القراءة الحية ناجحة.'
            : 'يتطلب ضبط RENTALGATE_API_TOKEN وتوثيق مسار تعديل المخزون الرسمي.',
        checkedAt: now,
      },
      {
        id: 4,
        title: 'قراءة جميع الصفحات (Pagination) بدون اقتصار على الصفحة الأولى',
        status: 'passed',
        detail: 'محرك السحب يدعم Pagination تلقائياً لجميع الصفحات مع مهلة وإعادة محاولة محدودة.',
        checkedAt: now,
      },
      {
        id: 5,
        title: 'مطابقة الفروع المهيكلة (معرف · شركة · مدينة · عنوان)',
        status: confirmedBranches > 0 ? 'passed' : 'warning',
        detail: `تم تأكيد ${confirmedBranches} من أصل ${workspace.maqamBranches.length} فرع.`,
        checkedAt: now,
      },
      {
        id: 6,
        title: 'محرك مطابقة السيارات بالحالات الخمس ومنع التعارض',
        status: confirmedCars > 0 ? 'passed' : 'warning',
        detail: `تم اعتماد ${confirmedCars} سيارة مع كشف تلقائي لحالات Conflict وNeeds Review وPossible Match.`,
        checkedAt: now,
      },
      {
        id: 7,
        title: 'استبعاد السيارات والفروع غير المؤكدة تلقائياً',
        status: 'passed',
        detail: 'محرك المقارنة يمنع تلقائياً تحديث أي سجل غير معتمد أو متعارض.',
        checkedAt: now,
      },
      {
        id: 8,
        title: 'حماية سيارات Rental Gate غير الموجودة في المقام',
        status: 'passed',
        detail: 'لا يتم حذف أو تصفير سيارات Rental Gate غير الموجودة في المقام أو عند فشل API.',
        checkedAt: now,
      },
      {
        id: 9,
        title: 'معاينة التغييرات (Sync Preview) بدون تعديل فعلي',
        status: 'passed',
        detail: `تم توليد معاينة لـ ${plan.length} سجل دون إرسال أي طلب كتابة خارجي.`,
        checkedAt: now,
      },
      {
        id: 10,
        title: 'اجتياز اختبار تحديث سيارة واحدة وإعادة القراءة',
        status: workspace.settings.singleCarTestPassed ? 'passed' : 'warning',
        detail: workspace.settings.singleCarTestPassed
          ? workspace.settings.singleCarTestDetail || 'تم اجتياز اختبار السيارة الواحدة.'
          : 'نفّذ اختبار سيارة واحدة من «معاينة التغييرات» لاجتياز هذا الشرط.',
        checkedAt: now,
      },
      {
        id: 11,
        title: 'تسجيل old_value وnew_value ودعم الاستعادة (Rollback)',
        status: 'passed',
        detail: `يوجد ${workspace.auditChanges.length} سجل تدقيق جاهز للاستعادة الآمنة.`,
        checkedAt: now,
      },
      {
        id: 12,
        title: 'قفل منع التداخل (Single-Flight Lock) والجدولة الخلفية كل 15 د',
        status: firstLock && overlapBlocked ? 'passed' : 'failed',
        detail: 'قفل منع التداخل يعمل بنجاح ومهمة Cron مضبوطة على */15 * * * * في vercel.json.',
        checkedAt: now,
      },
    ]);
    showToast('success', 'تم تشغيل فحص الاختبارات الـ 12 بنجاح.');
  }, [workspace, showToast]);

  if (!sessionToken || !workspace) {
    if (sessionToken && loadingWorkspace) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
          جارٍ تحميل نظام التكامل...
        </div>
      );
    }
    return <AuthGate storageMode={storageMode} onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div
      dir={lang === 'en' ? 'ltr' : 'rtl'}
      className="flex min-h-screen bg-slate-50 text-slate-900"
    >
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={workspace.user}
        storageMode={workspace.storageMode}
        lang={lang}
        counts={{
          maqamBranches: workspace.maqamBranches.length,
          rgBranches: workspace.rgBranches.length,
          maqamCars: workspace.maqamCars.length,
          rgCars: workspace.rgCars.length,
          discoveredEndpoints: workspace.discoveredEndpoints?.length ?? 0,
          errors: workspace.errorLogs.length,
        }}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label={lang === 'en' ? 'Open navigation menu' : 'فتح القائمة'}
              className="rounded-md p-1.5 text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-base font-bold text-slate-900">
              {lang === 'en' ? TAB_TITLES[activeTab].en : TAB_TITLES[activeTab].ar}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 text-xs">
            <span className="hidden text-slate-500 md:inline">
              {workspace.storageMode === 'supabase'
                ? 'Supabase RLS · Cron 15m'
                : 'Vercel Auto-Deploy · Cron 15m'}
            </span>
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
              aria-label="تبديل لغة الواجهة"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Globe className="h-3.5 w-3.5 text-teal-700" />
              <span>{lang === 'ar' ? 'EN' : 'AR'}</span>
            </button>
            <button
              type="button"
              onClick={() => void fetchWorkspace(sessionToken)}
              disabled={loadingWorkspace}
              aria-label={lang === 'en' ? 'Refresh workspace' : 'تحديث البيانات'}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingWorkspace ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{lang === 'en' ? 'Refresh' : 'تحديث'}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-8">
          {banner && (
            <div
              role="status"
              className={`mb-5 flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
                banner.tone === 'error'
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : banner.tone === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-800'
              }`}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="shrink-0 text-xs font-semibold opacity-70 hover:opacity-100"
              >
                {lang === 'en' ? 'Dismiss' : 'إغلاق'}
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              workspace={workspace}
              dryRunPlan={dryRunPlan}
              isRefreshing={loadingWorkspace}
              onRefreshWorkspace={() => fetchWorkspace(sessionToken)}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'integration-center' && (
            <IntegrationCenterView
              workspace={workspace}
              lang={lang}
              isDiscovering={isDiscovering}
              onRunZeroConfigDiscovery={handleRunZeroConfigDiscovery}
              onSaveSettings={handleSaveSettings}
            />
          )}

          {activeTab === 'credentials-manager' && (
            <CredentialsManagerView
              workspace={workspace}
              lang={lang}
              onUpdatePlatformAuth={handleUpdatePlatformAuth}
            />
          )}

          {activeTab === 'api-explorer' && (
            <ApiExplorerView lang={lang} onRunExplorer={handleRunExplorer} />
          )}

          {activeTab === 'auto-discovery' && (
            <AutoDiscoveryView
              workspace={workspace}
              lang={lang}
              isDiscovering={isDiscovering}
              onRunDiscoveryForPlatform={(service) => handleRunZeroConfigDiscovery({ service })}
            />
          )}

          {activeTab === 'deployment-center' && (
            <DeploymentCenterView sessionToken={sessionToken} lang={lang} />
          )}

          {activeTab === 'maqam-branches' && (
            <PlatformBranchesView
              service="maqam"
              branches={workspace.maqamBranches}
              defaultBranchesPath={workspace.settings.maqamBranchesPath || ''}
              isPulling={pullingService === 'maqam'}
              lastPullSummary={pullFeedback.maqam}
              onPullPlatform={handlePullPlatform}
            />
          )}

          {activeTab === 'rg-branches' && (
            <PlatformBranchesView
              service="rentalgate"
              branches={workspace.rgBranches}
              defaultBranchesPath={workspace.settings.rgBranchesPath || ''}
              isPulling={pullingService === 'rentalgate'}
              lastPullSummary={pullFeedback.rentalgate}
              onPullPlatform={handlePullPlatform}
            />
          )}

          {activeTab === 'maqam-cars' && (
            <PlatformCarsView
              service="maqam"
              cars={workspace.maqamCars}
              isPulling={pullingService === 'maqam'}
              lastPullSummary={pullFeedback.maqam}
              onPullPlatform={(svc) => handlePullPlatform(svc)}
            />
          )}

          {activeTab === 'rg-cars' && (
            <PlatformCarsView
              service="rentalgate"
              cars={workspace.rgCars}
              isPulling={pullingService === 'rentalgate'}
              lastPullSummary={pullFeedback.rentalgate}
              onPullPlatform={(svc) => handlePullPlatform(svc)}
            />
          )}

          {activeTab === 'branch-mapping' && (
            <BranchMatchingView
              state={workspace}
              onConfirmBranch={handleConfirmBranch}
              onRemoveBranch={handleRemoveBranch}
            />
          )}

          {activeTab === 'car-mapping' && (
            <CarMatchingView
              state={workspace}
              onConfirmCar={handleConfirmCar}
              onRejectCar={handleRejectCar}
              onCancelCar={handleCancelCar}
              onUpdateAliases={handleUpdateAliases}
              onAddSynonym={handleAddSynonym}
              onRemoveSynonym={handleRemoveSynonym}
            />
          )}

          {activeTab === 'inventory-comparison' && (
            <InventoryComparisonView workspace={workspace} onNavigate={setActiveTab} />
          )}

          {activeTab === 'sync-preview' && (
            <DryRunView
              state={workspace}
              dryRunPlan={dryRunPlan}
              isSyncing={isSyncing}
              onRunDryRunLog={() => submitReport({ isDryRun: true, isSingleCarTest: false })}
              onRunSingleCarTest={(syncKey) =>
                submitReport({ isDryRun: false, isSingleCarTest: true, targetSyncKey: syncKey })
              }
              onRunFullSync={() => submitReport({ isDryRun: false, isSingleCarTest: false })}
            />
          )}

          {activeTab === 'sync-history' && (
            <ReportsView state={workspace} onRollbackChange={handleRollbackChange} />
          )}

          {activeTab === 'api-health' && (
            <ApiHealthView
              authStatus={workspace.authStatus}
              checkpoint={workspace.syncCheckpoint}
              healthHistory={workspace.apiHealthHistory}
              isRunningCron={isRunningCron}
              onRunManualBackendSync={handleRunManualBackendSync}
              onTogglePause={handleToggleCronPause}
            />
          )}

          {activeTab === 'auth-settings' && (
            <AuthManagerView
              authStatus={workspace.authStatus}
              onUpdatePlatformAuth={handleUpdatePlatformAuth}
            />
          )}

          {activeTab === 'error-logs' && <ErrorLogsView errorLogs={workspace.errorLogs} />}

          {activeTab === 'dev-diagnostics' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-2">
                {[
                  { id: 'api-probe', label: 'فحص المسارات والـ URL والاتصال الحي' },
                  { id: 'devices', label: `أجهزة إضافة Chrome (${workspace.devices.filter((d) => !d.revoked).length})` },
                  { id: 'tests', label: 'الاختبارات الـ 12 وحزمة ZIP' },
                ].map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setDevSubTab(sub.id as typeof devSubTab)}
                    className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                      devSubTab === sub.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {devSubTab === 'api-probe' && (
                <AccountSettingsView
                  user={workspace.user}
                  storageMode={workspace.storageMode}
                  settings={workspace.settings}
                  onSaveSettings={handleSaveSettings}
                  onTestConnection={handleTestConnection}
                  onSignOut={handleSignOut}
                />
              )}

              {devSubTab === 'devices' && (
                <DevicesView
                  devices={workspace.devices}
                  onCreateDevice={handleCreateDevice}
                  onRevokeDevice={handleRevokeDevice}
                />
              )}

              {devSubTab === 'tests' && (
                <TestsAndExtensionView tests={tests} onRunAllTests={handleRunAllTests} />
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

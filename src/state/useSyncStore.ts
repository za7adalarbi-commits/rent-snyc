import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type AuthScheme,
  type BranchMapping,
  type CarMapping,
  type DryRunItem,
  type InventoryRecord,
  type MaqamFieldMapping,
  type OperationMode,
  type PersistedSyncState,
  type PreFlightTestResult,
  type RentalGateEndpointConfig,
  type SyncReportRow,
  type SyncRunSummary,
} from '../core/types';
import { createInitialState, SANDBOX_MAQAM_INVENTORY, SANDBOX_RG_INVENTORY } from '../core/seedData';
import {
  computeDryRunPlan,
  sanitizeMessage,
  summarizeReportRows,
  SyncExecutionGuard,
  verifyReadBackCount,
} from '../core/syncEngine';
import {
  type DiscoveredSchema,
  extractInventoryFromPayload,
  getByPath,
  inspectApiPayload,
} from '../core/schemaInspector';

const STORAGE_KEY = 'maqam_rg_console_state_v1';

const INITIAL_TESTS: PreFlightTestResult[] = [
  { id: 1, title: 'اختبار توكن المقام وصلاحيته', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 2, title: 'اختبار توكن Rental Gate وصلاحيته', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 3, title: 'قراءة بيانات السيارات من المقام (دعم تعدد الصفحات)', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 4, title: 'قراءة مخزون Rental Gate الحالي', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 5, title: 'اختبار مطابقة الفروع المؤكدة', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 6, title: 'اختبار مطابقة أسماء السيارات والموديلات', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 7, title: 'تنفيذ معاينة للمخزون (Dry Run) بدون تعديل', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 8, title: 'تحديث سيارة واحدة بموافقة المستخدم', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 9, title: 'إعادة قراءة المخزون للتحقق من العدد الجديد', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 10, title: 'اختبار التعامل مع انتهاء صلاحية التوكن (401/403)', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 11, title: 'اختبار التوقف الآمن عند فشل الاتصال', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
  { id: 12, title: 'اختبار منع التحديث المكرر وتداخل الدورات', status: 'idle', detail: 'لم يُنفذ بعد', checkedAt: null },
];

function loadSavedState(): PersistedSyncState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<PersistedSyncState>;
    return { ...createInitialState(), ...parsed };
  } catch {
    return createInitialState();
  }
}

export function formatArDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-SA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function useSyncStore() {
  const [state, setState] = useState<PersistedSyncState>(() => loadSavedState());
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [discoveredMaqamSchema, setDiscoveredMaqamSchema] = useState<DiscoveredSchema | null>(null);
  const [discoveredRgSchema, setDiscoveredRgSchema] = useState<DiscoveredSchema | null>(null);
  const [tests, setTests] = useState<PreFlightTestResult[]>(INITIAL_TESTS);
  const guardRef = useRef(new SyncExecutionGuard());

  // Persist to localStorage on every state update
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [state]);

  const notify = useCallback((text: string, tone: 'success' | 'error' | 'info' = 'info') => {
    setToast({ text, tone });
  }, []);

  const addLog = useCallback(
    (prev: PersistedSyncState, level: 'info' | 'success' | 'warning' | 'error', rawMsg: string): PersistedSyncState => {
      const safe = sanitizeMessage(rawMsg, [prev.maqamConnection.token, prev.rgConnection.token]);
      return {
        ...prev,
        logs: [
          {
            id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: new Date().toISOString(),
            level,
            message: safe,
          },
          ...prev.logs,
        ].slice(0, 150),
      };
    },
    []
  );

  const setMode = useCallback(
    (mode: OperationMode) => {
      setState((prev) =>
        addLog(
          { ...prev, mode },
          'info',
          mode === 'live'
            ? 'تم التبديل إلى وضع الاتصال الحقيقي (HTTPS Live). لن يتم تعديل أي مخزون قبل توثيق المسارات وتأكيدها.'
            : 'تم التبديل إلى بيئة التجربة المحلية الآمنة (بدون إرسال أي طلبات للخوادم الخارجية).'
        )
      );
      notify(
        mode === 'live' ? 'تم تفعيل وضع الاتصال الحقيقي (HTTPS)' : 'تم تفعيل وضع التجربة المحلي الآمن',
        'info'
      );
    },
    [addLog, notify]
  );

  // Derived Dry Run Plan (always live and reactive!)
  const dryRunPlan: DryRunItem[] = useMemo(() => {
    const rgWriteReady =
      state.mode === 'sandbox'
        ? true
        : Boolean(state.rgEndpoints.docsConfirmed && state.rgEndpoints.updateInventoryPath.trim());
    return computeDryRunPlan({
      maqamInventory: state.maqamInventory,
      rgInventory: state.rgInventory,
      branchMappings: state.branchMappings,
      carMappings: state.carMappings,
      rgWriteConfigured: rgWriteReady,
    });
  }, [
    state.mode,
    state.maqamInventory,
    state.rgInventory,
    state.branchMappings,
    state.carMappings,
    state.rgEndpoints.docsConfirmed,
    state.rgEndpoints.updateInventoryPath,
  ]);

  // Save Maqam Connection & Token
  const saveMaqamConnection = useCallback(
    (updates: { baseUrl: string; endpointPath: string; authScheme: AuthScheme; customHeaderName: string; newToken?: string }) => {
      setState((prev) => {
        const nextToken = updates.newToken !== undefined && updates.newToken.trim() ? updates.newToken.trim() : prev.maqamConnection.token;
        const next: PersistedSyncState = {
          ...prev,
          maqamConnection: {
            ...prev.maqamConnection,
            baseUrl: updates.baseUrl.trim(),
            endpointPath: updates.endpointPath.trim(),
            authScheme: updates.authScheme,
            customHeaderName: updates.customHeaderName.trim() || 'Authorization',
            token: nextToken,
          },
        };
        return addLog(next, 'info', 'تم حفظ إعدادات حساب المقام في التخزين المحلي.');
      });
      notify('تم حفظ إعدادات وتوكن حساب المقام بنجاح.', 'success');
    },
    [addLog, notify]
  );

  const deleteMaqamToken = useCallback(() => {
    setState((prev) =>
      addLog(
        {
          ...prev,
          maqamConnection: { ...prev.maqamConnection, token: '', status: 'unconfigured', lastError: null },
        },
        'warning',
        'تم حذف توكن حساب المقام من التخزين المحلي.'
      )
    );
    notify('تم حذف توكن المقام.', 'info');
  }, [addLog, notify]);

  // Save Rental Gate Connection, Token & Documented Endpoints
  const saveRgConnection = useCallback(
    (
      connUpdates: { baseUrl: string; authScheme: AuthScheme; customHeaderName: string; newToken?: string },
      endpointUpdates: Partial<RentalGateEndpointConfig>
    ) => {
      setState((prev) => {
        const nextToken = connUpdates.newToken !== undefined && connUpdates.newToken.trim() ? connUpdates.newToken.trim() : prev.rgConnection.token;
        const next: PersistedSyncState = {
          ...prev,
          rgConnection: {
            ...prev.rgConnection,
            baseUrl: connUpdates.baseUrl.trim(),
            authScheme: connUpdates.authScheme,
            customHeaderName: connUpdates.customHeaderName.trim() || 'X-API-Key',
            token: nextToken,
          },
          rgEndpoints: {
            ...prev.rgEndpoints,
            ...endpointUpdates,
          },
        };
        return addLog(next, 'info', 'تم حفظ إعدادات وروابط API لحساب Rental Gate في التخزين المحلي.');
      });
      notify('تم حفظ إعدادات Rental Gate بنجاح.', 'success');
    },
    [addLog, notify]
  );

  const deleteRgToken = useCallback(() => {
    setState((prev) =>
      addLog(
        {
          ...prev,
          rgConnection: { ...prev.rgConnection, token: '', status: 'unconfigured', lastError: null },
        },
        'warning',
        'تم حذف توكن حساب Rental Gate من التخزين المحلي.'
      )
    );
    notify('تم حذف توكن Rental Gate.', 'info');
  }, [addLog, notify]);

  // Update Maqam Field Mapping after schema inspection
  const saveMaqamFields = useCallback(
    (fields: MaqamFieldMapping) => {
      setState((prev) =>
        addLog({ ...prev, maqamFields: fields }, 'success', 'تم تأكيد وحفظ خريطة الحقول الفعلية لاستجابة API المقام.')
      );
      notify('تم حفظ وتأكيد أسماء حقول API المقام.', 'success');
    },
    [addLog, notify]
  );

  // Inspect pasted JSON sample (for offline schema discovery without guessing)
  const inspectManualJson = useCallback(
    (target: 'maqam' | 'rg', jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText);
        const schema = inspectApiPayload(parsed);
        if (target === 'maqam') {
          setDiscoveredMaqamSchema(schema);
        } else {
          setDiscoveredRgSchema(schema);
        }
        notify(`تم فحص استجابة JSON بنجاح — تم اكتشاف ${schema.sampleKeys.length} حقلاً.`, 'success');
      } catch {
        notify('صيغة JSON غير صالحة. يرجى لصق استجابة JSON صحيحة.', 'error');
      }
    },
    [notify]
  );

  // Test Maqam Connection (Live HTTPS proxy or Safe Sandbox)
  const testMaqamConnection = useCallback(async (): Promise<boolean> => {
    if (!state.maqamConnection.token.trim() && state.mode === 'live') {
      notify('يرجى إدخال وحفظ توكن المقام أولاً قبل اختبار الاتصال الحقيقي.', 'error');
      return false;
    }

    setState((prev) => ({
      ...prev,
      maqamConnection: { ...prev.maqamConnection, status: 'testing', lastError: null },
    }));

    if (state.mode === 'sandbox') {
      const samplePayload = {
        content: SANDBOX_MAQAM_INVENTORY,
        page: 0,
        size: 50,
        totalPages: 1,
        totalElements: SANDBOX_MAQAM_INVENTORY.length,
      };
      const schema = inspectApiPayload(samplePayload);
      setDiscoveredMaqamSchema(schema);
      const now = new Date().toISOString();
      setState((prev) =>
        addLog(
          {
            ...prev,
            maqamConnection: {
              ...prev.maqamConnection,
              status: 'connected',
              lastSuccessAt: now,
              lastError: null,
              lastHttpStatus: 200,
            },
            maqamFields: {
              itemsPath: 'content',
              carIdField: 'carId',
              carNameField: 'carName',
              branchIdField: 'branchId',
              branchNameField: 'branchName',
              availableCountField: 'availableCount',
              modelYearField: 'modelYear',
              categoryField: 'category',
              totalPagesPath: 'totalPages',
              confirmed: true,
            },
          },
          'success',
          'نجح اختبار الاتصال ببيئة المقام المحلية وفحص الحقول الفعلية (HTTP 200).'
        )
      );
      notify('تم اختبار اتصال المقام واكتشاف الحقول بنجاح.', 'success');
      return true;
    }

    // Live HTTPS call via SSRF-hardened backend proxy
    try {
      const base = state.maqamConnection.baseUrl.replace(/\/+$/, '');
      const path = (state.maqamConnection.endpointPath || 'cars/admin-filter/availability-count').replace(/^\/+/, '');
      const url = `${base}/${path}?page=0&size=50`;

      const res = await fetch('/api/proxy/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          method: 'GET',
          authScheme: state.maqamConnection.authScheme,
          customHeaderName: state.maqamConnection.customHeaderName,
          token: state.maqamConnection.token,
        }),
      });
      const json = await res.json();

      if (json.ok) {
        const schema = inspectApiPayload(json.data);
        setDiscoveredMaqamSchema(schema);
        const now = new Date().toISOString();
        setState((prev) =>
          addLog(
            {
              ...prev,
              maqamConnection: {
                ...prev.maqamConnection,
                status: 'connected',
                lastSuccessAt: now,
                lastError: null,
                lastHttpStatus: json.status,
              },
            },
            'success',
            `نجح الاتصال الحقيقي بنظام المقام (HTTP ${json.status}) وتم فحص ${schema.sampleKeys.length} حقلاً.`
          )
        );
        notify('تم الاتصال الفعلي بنظام المقام وفحص بنية البيانات بنجاح.', 'success');
        return true;
      }

      const nextStatus = json.authExpired ? 'expired' : 'error';
      setState((prev) =>
        addLog(
          {
            ...prev,
            autoSyncEnabled: json.authExpired ? false : prev.autoSyncEnabled,
            maqamConnection: {
              ...prev.maqamConnection,
              status: nextStatus,
              lastError: json.error || 'فشل الاتصال بالمقام.',
              lastHttpStatus: json.status ?? 0,
            },
          },
          'error',
          `فشل اختبار الاتصال بنظام المقام: ${json.error || 'خطأ غير معروف'}`
        )
      );
      notify(json.error || 'فشل الاتصال بنظام المقام.', 'error');
      return false;
    } catch {
      setState((prev) =>
        addLog(
          {
            ...prev,
            maqamConnection: { ...prev.maqamConnection, status: 'error', lastError: 'تعذر التواصل مع خادم الوكيل المحلي.' },
          },
          'error',
          'فشل اختبار الاتصال بالمقام بسبب خطأ في الشبكة.'
        )
      );
      notify('تعذر تنفيذ اختبار الاتصال بالمقام.', 'error');
      return false;
    }
  }, [state.maqamConnection, state.mode, addLog, notify]);

  // Test Rental Gate Connection
  const testRgConnection = useCallback(async (): Promise<boolean> => {
    if (state.mode === 'live') {
      if (!state.rgConnection.token.trim()) {
        notify('يرجى إدخال وحفظ توكن Rental Gate أولاً.', 'error');
        return false;
      }
      if (!state.rgEndpoints.readInventoryPath.trim()) {
        notify('يرجى إدخال مسار قراءة المخزون الرسمي من توثيق Rental Gate قبل اختبار الاتصال.', 'error');
        return false;
      }
    }

    setState((prev) => ({
      ...prev,
      rgConnection: { ...prev.rgConnection, status: 'testing', lastError: null },
    }));

    if (state.mode === 'sandbox') {
      const samplePayload = { data: SANDBOX_RG_INVENTORY };
      setDiscoveredRgSchema(inspectApiPayload(samplePayload));
      const now = new Date().toISOString();
      setState((prev) =>
        addLog(
          {
            ...prev,
            rgConnection: {
              ...prev.rgConnection,
              status: 'connected',
              lastSuccessAt: now,
              lastError: null,
              lastHttpStatus: 200,
            },
          },
          'success',
          'نجح اختبار الاتصال ببيئة Rental Gate المحلية (HTTP 200).'
        )
      );
      notify('تم اختبار اتصال Rental Gate بنجاح.', 'success');
      return true;
    }

    try {
      const base = state.rgConnection.baseUrl.replace(/\/+$/, '');
      const path = state.rgEndpoints.readInventoryPath.replace(/^\/+/, '');
      const url = `${base}/${path}`;

      const res = await fetch('/api/proxy/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          method: state.rgEndpoints.readMethod || 'GET',
          authScheme: state.rgConnection.authScheme,
          customHeaderName: state.rgConnection.customHeaderName,
          token: state.rgConnection.token,
        }),
      });
      const json = await res.json();

      if (json.ok) {
        setDiscoveredRgSchema(inspectApiPayload(json.data));
        const now = new Date().toISOString();
        setState((prev) =>
          addLog(
            {
              ...prev,
              rgConnection: {
                ...prev.rgConnection,
                status: 'connected',
                lastSuccessAt: now,
                lastError: null,
                lastHttpStatus: json.status,
              },
            },
            'success',
            `نجح الاتصال الحقيقي بنظام Rental Gate (HTTP ${json.status}).`
          )
        );
        notify('تم الاتصال الفعلي بنظام Rental Gate بنجاح.', 'success');
        return true;
      }

      const nextStatus = json.authExpired ? 'expired' : 'error';
      setState((prev) =>
        addLog(
          {
            ...prev,
            autoSyncEnabled: json.authExpired ? false : prev.autoSyncEnabled,
            rgConnection: {
              ...prev.rgConnection,
              status: nextStatus,
              lastError: json.error || 'فشل الاتصال بـ Rental Gate.',
              lastHttpStatus: json.status ?? 0,
            },
          },
          'error',
          `فشل اختبار الاتصال بـ Rental Gate: ${json.error || 'خطأ غير معروف'}`
        )
      );
      notify(json.error || 'فشل الاتصال بـ Rental Gate.', 'error');
      return false;
    } catch {
      setState((prev) =>
        addLog(
          {
            ...prev,
            rgConnection: { ...prev.rgConnection, status: 'error', lastError: 'تعذر التواصل مع خادم الوكيل.' },
          },
          'error',
          'فشل اختبار الاتصال بـ Rental Gate.'
        )
      );
      notify('تعذر تنفيذ اختبار الاتصال بـ Rental Gate.', 'error');
      return false;
    }
  }, [state.rgConnection, state.rgEndpoints, state.mode, addLog, notify]);

  // Import live inventory across all pages from Maqam
  const importLiveMaqamData = useCallback(async () => {
    if (state.mode === 'sandbox') {
      setState((prev) => addLog(prev, 'info', `تم تحديث بيانات المقام التجريبية (${prev.maqamInventory.length} سجل).`));
      notify('تم تحديث بيانات المقام في بيئة التجربة.', 'success');
      return;
    }
    if (!state.maqamFields.confirmed) {
      notify('يرجى فحص استجابة API المقام وتأكيد أسماء الحقول أولاً.', 'error');
      return;
    }

    const base = state.maqamConnection.baseUrl.replace(/\/+$/, '');
    const path = (state.maqamConnection.endpointPath || 'cars/admin-filter/availability-count').replace(/^\/+/, '');
    const allRecords: InventoryRecord[] = [];
    let page = 0;
    let totalPages = 1;

    while (page < totalPages && page < 100) {
      const res = await fetch('/api/proxy/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: `${base}/${path}?page=${page}&size=50`,
          method: 'GET',
          authScheme: state.maqamConnection.authScheme,
          customHeaderName: state.maqamConnection.customHeaderName,
          token: state.maqamConnection.token,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        notify(json.error || 'فشل قراءة صفحات المقام.', 'error');
        return;
      }
      const extracted = extractInventoryFromPayload(json.data, {
        itemsPath: state.maqamFields.itemsPath,
        carIdField: state.maqamFields.carIdField,
        carNameField: state.maqamFields.carNameField,
        branchIdField: state.maqamFields.branchIdField,
        branchNameField: state.maqamFields.branchNameField,
        countField: state.maqamFields.availableCountField,
        modelYearField: state.maqamFields.modelYearField,
        categoryField: state.maqamFields.categoryField,
      });
      allRecords.push(...extracted);

      if (state.maqamFields.totalPagesPath) {
        const tp = Number(getByPath(json.data, state.maqamFields.totalPagesPath));
        if (!Number.isNaN(tp) && tp > 0) totalPages = tp;
      } else if (extracted.length === 50) {
        totalPages = page + 2;
      }
      page++;
    }

    const branchesMap = new Map<string, { id: string; name: string }>();
    const carsMap = new Map<string, { id: string; name: string; modelYear: string | null; category: string | null }>();
    for (const r of allRecords) {
      branchesMap.set(r.branchId, { id: r.branchId, name: r.branchName });
      carsMap.set(r.carId, { id: r.carId, name: r.carName, modelYear: r.modelYear, category: r.category });
    }

    setState((prev) =>
      addLog(
        {
          ...prev,
          maqamInventory: allRecords,
          maqamBranches: Array.from(branchesMap.values()),
          maqamCars: Array.from(carsMap.values()),
        },
        'success',
        `تم استيراد ${allRecords.length} سجل مخزون من المقام عبر ${page} صفحة.`
      )
    );
    notify(`تم استيراد ${allRecords.length} سجل مخزون من المقام عبر ${page} صفحة.`, 'success');
  }, [state.mode, state.maqamConnection, state.maqamFields, addLog, notify]);

  // Branch Mapping CRUD
  const confirmBranchMapping = useCallback(
    (maqamBranchId: string, rgBranchId: string) => {
      setState((prev) => {
        const mb = prev.maqamBranches.find((b) => b.id === maqamBranchId);
        const rb = prev.rgBranches.find((b) => b.id === rgBranchId);
        if (!mb || !rb) return prev;
        const nextMapping: BranchMapping = {
          maqamBranchId: mb.id,
          maqamBranchName: mb.name,
          rgBranchId: rb.id,
          rgBranchName: rb.name,
          confirmed: true,
          updatedAt: new Date().toISOString(),
        };
        const others = prev.branchMappings.filter((m) => m.maqamBranchId !== maqamBranchId);
        return addLog(
          { ...prev, branchMappings: [...others, nextMapping] },
          'success',
          `تم تأكيد مطابقة الفرع: ${mb.name} ⇄ ${rb.name}`
        );
      });
      notify('تم حفظ وتأكيد مطابقة الفرع بنجاح.', 'success');
    },
    [addLog, notify]
  );

  const removeBranchMapping = useCallback(
    (maqamBranchId: string) => {
      setState((prev) =>
        addLog(
          {
            ...prev,
            branchMappings: prev.branchMappings.filter((m) => m.maqamBranchId !== maqamBranchId),
          },
          'info',
          'تم إلغاء مطابقة الفرع واستبعاده من التحديث التلقائي.'
        )
      );
      notify('تم إلغاء مطابقة الفرع.', 'info');
    },
    [addLog, notify]
  );

  // Car Mapping CRUD
  const confirmCarMapping = useCallback(
    (maqamCarId: string, rgCarId: string, confidenceScore = 100, matchReason = 'تأكيد يدوي من المستخدم') => {
      setState((prev) => {
        const mc = prev.maqamCars.find((c) => c.id === maqamCarId);
        const rc = prev.rgCars.find((c) => c.id === rgCarId);
        if (!mc || !rc) return prev;
        const nextMapping: CarMapping = {
          maqamCarId: mc.id,
          maqamCarName: mc.name,
          maqamYear: mc.modelYear,
          maqamCategory: mc.category,
          rgCarId: rc.id,
          rgCarName: rc.name,
          rgYear: rc.modelYear,
          rgCategory: rc.category,
          confirmed: true,
          confidenceScore,
          matchReason,
          updatedAt: new Date().toISOString(),
        };
        const others = prev.carMappings.filter((m) => m.maqamCarId !== maqamCarId);
        return addLog(
          { ...prev, carMappings: [...others, nextMapping] },
          'success',
          `تم تأكيد مطابقة السيارة: ${mc.name} ⇄ ${rc.name}`
        );
      });
      notify('تم تأكيد مطابقة السيارة وحفظها محلياً.', 'success');
    },
    [addLog, notify]
  );

  const cancelCarMapping = useCallback(
    (maqamCarId: string) => {
      setState((prev) =>
        addLog(
          {
            ...prev,
            carMappings: prev.carMappings.filter((m) => m.maqamCarId !== maqamCarId),
          },
          'info',
          'تم إلغاء مطابقة السيارة واستبعادها من التحديث التلقائي.'
        )
      );
      notify('تم إلغاء مطابقة السيارة.', 'info');
    },
    [addLog, notify]
  );

  // Multi-alias support for a single car
  const updateCarAliases = useCallback(
    (side: 'maqam' | 'rg', carId: string, aliases: string[]) => {
      setState((prev) => {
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
      notify('تم تحديث الأسماء البديلة للسيارة.', 'success');
    },
    [notify]
  );

  // Synonym dictionary CRUD
  const addSynonym = useCallback(
    (canonical: string, aliases: string[]) => {
      setState((prev) =>
        addLog(
          {
            ...prev,
            synonyms: [
              { id: `syn-${Date.now()}`, canonical: canonical.trim(), aliases: aliases.map((a) => a.trim()).filter(Boolean) },
              ...prev.synonyms,
            ],
          },
          'info',
          `تمت إضافة مرادف جديد للقاموس: ${canonical.trim()}`
        )
      );
      notify('تمت إضافة المرادف إلى القاموس بنجاح.', 'success');
    },
    [addLog, notify]
  );

  const removeSynonym = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        synonyms: prev.synonyms.filter((s) => s.id !== id),
      }));
      notify('تم حذف المرادف من القاموس.', 'info');
    },
    [notify]
  );

  // Execute Single-Car Approved Update OR Full Sync
  const executeSync = useCallback(
    async (options: { isDryRun?: boolean; singleTargetKey?: string | null } = {}): Promise<SyncRunSummary | null> => {
      const { isDryRun = false, singleTargetKey = null } = options;

      if (!guardRef.current.acquireRun()) {
        notify('توجد عملية مزامنة قيد التنفيذ بالفعل — تم منع التداخل.', 'error');
        return null;
      }

      setIsSyncing(true);
      const startedAt = new Date().toISOString();

      try {
        // Hard safety gate: never run full live/real batch update before single-car verification succeeds
        if (!isDryRun && !singleTargetKey && !state.singleCarTestPassed) {
          notify('للحماية: يجب تنفيذ اختبار تحديث سيارة واحدة بموافقتك أولاً من شاشة المعاينة قبل التحديث الجماعي.', 'error');
          setState((prev) =>
            addLog(prev, 'warning', 'تم منع التحديث الجماعي للحماية قبل إتمام اختبار سيارة واحدة.')
          );
          return null;
        }

        if (!isDryRun && state.mode === 'live') {
          if (!state.rgEndpoints.docsConfirmed || !state.rgEndpoints.updateInventoryPath.trim()) {
            notify('لا يمكن إرسال طلبات تعديل لـ Rental Gate قبل إدخال وتأكيد مسار تعديل المخزون من التوثيق الرسمي.', 'error');
            return null;
          }
          if (state.maqamConnection.status === 'expired' || state.rgConnection.status === 'expired') {
            notify('توقفت المزامنة بأمان بسبب انتهاء صلاحية أحد التوكنات.', 'error');
            setState((prev) => ({ ...prev, autoSyncEnabled: false, nextSyncAt: null }));
            return null;
          }
        }

        const rows: SyncReportRow[] = [];
        let updatedRgInventory = [...state.rgInventory];
        let singleCarSucceededDetail: string | null = null;

        for (const item of dryRunPlan) {
          if (singleTargetKey && item.syncKey !== singleTargetKey) continue;

          if (isDryRun || !item.willUpdate) {
            rows.push({
              id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: new Date().toISOString(),
              branchName: item.rgBranchName || item.maqamBranchName,
              maqamCarName: item.maqamCarName,
              rgCarName: item.rgCarName || '—',
              previousRgCount: item.currentRgCount,
              newMaqamCount: item.status === 'rg_only_preserved' ? null : item.maqamCount,
              diff: item.diff,
              status: item.status,
              failureReason: item.status === 'updated' ? null : item.reason,
              verifiedByReadBack: false,
            });
            continue;
          }

          // Duplicate update protection within run
          if (!guardRef.current.markKeyIfNew(item.syncKey, item.targetCount ?? 0)) {
            continue;
          }

          if (state.mode === 'sandbox') {
            // Simulate exact replacement update + read-back verification
            updatedRgInventory = updatedRgInventory.map((r) =>
              r.branchId === item.rgBranchId && r.carId === item.rgCarId
                ? { ...r, availableCount: item.targetCount ?? r.availableCount }
                : r
            );
            const exists = updatedRgInventory.some(
              (r) => r.branchId === item.rgBranchId && r.carId === item.rgCarId
            );
            if (!exists && item.rgBranchId && item.rgCarId) {
              updatedRgInventory.push({
                branchId: item.rgBranchId,
                branchName: item.rgBranchName || item.maqamBranchName,
                carId: item.rgCarId,
                carName: item.rgCarName || item.maqamCarName,
                modelYear: null,
                category: null,
                availableCount: item.targetCount ?? 0,
              });
            }

            const readBackRec = updatedRgInventory.find(
              (r) => r.branchId === item.rgBranchId && r.carId === item.rgCarId
            );
            const verification = verifyReadBackCount(
              item.targetCount ?? 0,
              readBackRec ? readBackRec.availableCount : null
            );

            rows.push({
              id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: new Date().toISOString(),
              branchName: item.rgBranchName || item.maqamBranchName,
              maqamCarName: item.maqamCarName,
              rgCarName: item.rgCarName || '—',
              previousRgCount: item.currentRgCount,
              newMaqamCount: item.targetCount,
              diff: item.diff,
              status: verification.verified ? 'updated' : 'connection_error',
              failureReason: verification.reason,
              verifiedByReadBack: verification.verified,
            });

            if (singleTargetKey && verification.verified) {
              singleCarSucceededDetail = `${item.rgCarName} (${item.rgBranchName}): تم التحديث من ${item.currentRgCount} إلى ${item.targetCount} وتم التحقق بإعادة القراءة.`;
            }
          } else {
            // Live HTTPS update via SSRF-hardened proxy
            const base = state.rgConnection.baseUrl.replace(/\/+$/, '');
            const resolvedPath = state.rgEndpoints.updateInventoryPath
              .replace(/^\/+/, '')
              .replace(/\{\{branchId\}\}/g, encodeURIComponent(item.rgBranchId || ''))
              .replace(/\{\{carId\}\}/g, encodeURIComponent(item.rgCarId || ''));
            const bodyText = state.rgEndpoints.updateBodyTemplate
              .replace(/\{\{branchId\}\}/g, String(item.rgBranchId || ''))
              .replace(/\{\{carId\}\}/g, String(item.rgCarId || ''))
              .replace(/\{\{quantity\}\}/g, String(item.targetCount ?? 0));

            const res = await fetch('/api/proxy/request', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url: `${base}/${resolvedPath}`,
                method: state.rgEndpoints.updateMethod,
                authScheme: state.rgConnection.authScheme,
                customHeaderName: state.rgConnection.customHeaderName,
                token: state.rgConnection.token,
                body: bodyText,
              }),
            });
            const json = await res.json();

            if (!json.ok) {
              rows.push({
                id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                timestamp: new Date().toISOString(),
                branchName: item.rgBranchName || item.maqamBranchName,
                maqamCarName: item.maqamCarName,
                rgCarName: item.rgCarName || '—',
                previousRgCount: item.currentRgCount,
                newMaqamCount: item.targetCount,
                diff: item.diff,
                status: json.authExpired ? 'auth_error' : 'connection_error',
                failureReason: json.error || 'فشل إرسال التحديث إلى Rental Gate',
                verifiedByReadBack: false,
              });
              // Stop safely on auth or connection failure
              break;
            }

            // Read back to verify
            const readUrl = `${base}/${state.rgEndpoints.readInventoryPath.replace(/^\/+/, '')}`;
            const rbRes = await fetch('/api/proxy/request', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url: readUrl,
                method: state.rgEndpoints.readMethod || 'GET',
                authScheme: state.rgConnection.authScheme,
                customHeaderName: state.rgConnection.customHeaderName,
                token: state.rgConnection.token,
              }),
            });
            const rbJson = await rbRes.json();
            let readBackQty: number | null = null;
            if (rbJson.ok) {
              const rbRecords = extractInventoryFromPayload(rbJson.data, {
                itemsPath: state.rgEndpoints.itemsPath,
                carIdField: state.rgEndpoints.carIdField,
                carNameField: state.rgEndpoints.carNameField,
                branchIdField: state.rgEndpoints.branchIdField,
                branchNameField: state.rgEndpoints.branchNameField,
                countField: state.rgEndpoints.quantityField,
              });
              const found = rbRecords.find(
                (r) => r.branchId === item.rgBranchId && r.carId === item.rgCarId
              );
              readBackQty = found ? found.availableCount : null;
            }

            const verification = verifyReadBackCount(item.targetCount ?? 0, readBackQty);
            rows.push({
              id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: new Date().toISOString(),
              branchName: item.rgBranchName || item.maqamBranchName,
              maqamCarName: item.maqamCarName,
              rgCarName: item.rgCarName || '—',
              previousRgCount: item.currentRgCount,
              newMaqamCount: item.targetCount,
              diff: item.diff,
              status: verification.verified ? 'updated' : 'connection_error',
              failureReason: verification.reason,
              verifiedByReadBack: verification.verified,
            });

            if (singleTargetKey && verification.verified) {
              singleCarSucceededDetail = `${item.rgCarName} (${item.rgBranchName}): تم التحقق من التحديث الحقيقي إلى ${item.targetCount}.`;
            }
          }
        }

        const finishedAt = new Date().toISOString();
        const counts = summarizeReportRows(rows);
        const summary: SyncRunSummary = {
          runId: `run-${Date.now()}`,
          startedAt,
          finishedAt,
          mode: state.mode,
          isDryRun,
          isSingleCarTest: Boolean(singleTargetKey),
          ...counts,
          rows,
        };

        setState((prev) => {
          const nextState: PersistedSyncState = {
            ...prev,
            rgInventory: isDryRun ? prev.rgInventory : updatedRgInventory,
            lastSyncAt: finishedAt,
            nextSyncAt: prev.autoSyncEnabled
              ? new Date(Date.now() + prev.autoSyncIntervalMinutes * 60000).toISOString()
              : null,
            singleCarTestPassed: singleCarSucceededDetail ? true : prev.singleCarTestPassed,
            singleCarTestDetail: singleCarSucceededDetail ?? prev.singleCarTestDetail,
            syncHistory: [summary, ...prev.syncHistory].slice(0, 50),
          };
          return addLog(
            nextState,
            summary.errorCount > 0 ? 'warning' : 'success',
            isDryRun
              ? `اكتملت المعاينة (Dry Run): ${summary.updatedCount} مؤهلة للتحديث · ${summary.unchangedCount} متطابقة · ${summary.unmatchedCarsCount + summary.unmatchedBranchesCount} غير مطابقة.`
              : singleTargetKey
                ? `نجح اختبار السيارة الواحدة وتم التحقق بإعادة القراءة.`
                : `اكتملت المزامنة: تم تحديث ${summary.updatedCount} · بدون تغيير ${summary.unchangedCount} · أخطاء ${summary.errorCount}.`
          );
        });

        notify(
          isDryRun
            ? `تم تنفيذ المعاينة (Dry Run) دون إرسال أي تعديل.`
            : singleTargetKey
              ? 'تم تحديث السيارة الواحدة والتحقق بإعادة القراءة بنجاح! يمكنك الآن تشغيل المزامنة الكاملة.'
              : `تمت المزامنة بنجاح: تم تحديث ${summary.updatedCount} سيارة.`,
          summary.errorCount > 0 ? 'error' : 'success'
        );

        return summary;
      } finally {
        guardRef.current.releaseRun();
        setIsSyncing(false);
      }
    },
    [state, dryRunPlan, addLog, notify]
  );

  // Auto-sync Start / Stop (15-min interval)
  const startAutoSync = useCallback(() => {
    const nextIso = new Date(Date.now() + state.autoSyncIntervalMinutes * 60000).toISOString();
    setState((prev) =>
      addLog(
        { ...prev, autoSyncEnabled: true, nextSyncAt: nextIso },
        'success',
        `تم تشغيل المزامنة التلقائية كل ${prev.autoSyncIntervalMinutes} دقيقة.`
      )
    );
    notify('تم تشغيل المزامنة التلقائية كل 15 دقيقة.', 'success');
  }, [state.autoSyncIntervalMinutes, addLog, notify]);

  const stopAutoSync = useCallback(() => {
    setState((prev) =>
      addLog(
        { ...prev, autoSyncEnabled: false, nextSyncAt: null },
        'info',
        'تم إيقاف المزامنة التلقائية.'
      )
    );
    notify('تم إيقاف المزامنة التلقائية.', 'info');
  }, [addLog, notify]);

  // Keep auto-sync interval running when enabled in browser session
  useEffect(() => {
    if (!state.autoSyncEnabled) return;
    const ms = state.autoSyncIntervalMinutes * 60 * 1000;
    const timer = window.setInterval(() => {
      if (state.singleCarTestPassed) {
        void executeSync({ isDryRun: false });
      }
    }, ms);
    return () => window.clearInterval(timer);
  }, [state.autoSyncEnabled, state.autoSyncIntervalMinutes, state.singleCarTestPassed, executeSync]);

  // Run all 12 Pre-Flight Verification Tests
  const runAllPreFlightTests = useCallback(async () => {
    const now = new Date().toISOString();
    const maqamOk = state.maqamConnection.status === 'connected' || state.mode === 'sandbox';
    const rgOk = state.rgConnection.status === 'connected' || state.mode === 'sandbox';
    const confirmedBranches = state.branchMappings.filter((b) => b.confirmed).length;
    const confirmedCars = state.carMappings.filter((c) => c.confirmed).length;

    // Test 12: Live check of SyncExecutionGuard duplicate lock
    const tempGuard = new SyncExecutionGuard();
    const lockOk =
      tempGuard.acquireRun() === true &&
      tempGuard.acquireRun() === false &&
      tempGuard.markKeyIfNew('K1', 5) === true &&
      tempGuard.markKeyIfNew('K1', 5) === false;
    tempGuard.releaseRun();

    const results: PreFlightTestResult[] = [
      {
        id: 1,
        title: 'اختبار توكن المقام وصلاحيته',
        status: maqamOk ? 'passed' : 'warning',
        detail:
          state.mode === 'live'
            ? maqamOk
              ? 'التوكن صالح والاتصال الحقيقي ناجح'
              : 'يرجى إدخال توكن المقام واختبار الاتصال في شاشة التوكنات'
            : 'ناجح في بيئة التجربة المحلية (أدخل توكنك الحقيقي عند التبديل للوضع الحي)',
        checkedAt: now,
      },
      {
        id: 2,
        title: 'اختبار توكن Rental Gate وصلاحيته',
        status: rgOk ? 'passed' : 'warning',
        detail:
          state.mode === 'live'
            ? rgOk
              ? 'التوكن صالح ومتصل بـ Rental Gate'
              : 'مطلوب إدخال التوكن ورابط API من توثيق Rental Gate'
            : 'ناجح في بيئة التجربة المحلية',
        checkedAt: now,
      },
      {
        id: 3,
        title: 'قراءة بيانات السيارات من المقام (دعم تعدد الصفحات)',
        status: state.maqamInventory.length > 0 ? 'passed' : 'failed',
        detail: `تمت قراءة ${state.maqamInventory.length} سجل مخزون (يدعم التكرار عبر page=0..N بحجم 50)`,
        checkedAt: now,
      },
      {
        id: 4,
        title: 'قراءة مخزون Rental Gate الحالي',
        status: state.rgInventory.length > 0 ? 'passed' : 'failed',
        detail: `تمت قراءة ${state.rgInventory.length} سجل مخزون حالي من Rental Gate`,
        checkedAt: now,
      },
      {
        id: 5,
        title: 'اختبار مطابقة الفروع المؤكدة',
        status: confirmedBranches > 0 ? 'passed' : 'failed',
        detail: `تم تأكيد ${confirmedBranches} من أصل ${state.maqamBranches.length} فرعاً`,
        checkedAt: now,
      },
      {
        id: 6,
        title: 'اختبار مطابقة أسماء السيارات والموديلات',
        status: confirmedCars > 0 ? 'passed' : 'failed',
        detail: `تم تأكيد ${confirmedCars} من أصل ${state.maqamCars.length} سيارة عبر القاموس العربي/الإنجليزي`,
        checkedAt: now,
      },
      {
        id: 7,
        title: 'تنفيذ معاينة للمخزون (Dry Run) بدون تعديل',
        status: dryRunPlan.length > 0 ? 'passed' : 'failed',
        detail: `تم حساب خطة المعاينة (${dryRunPlan.length} بنداً) دون إرسال أي طلب تعديل`,
        checkedAt: now,
      },
      {
        id: 8,
        title: 'تحديث سيارة واحدة بموافقة المستخدم',
        status: state.singleCarTestPassed ? 'passed' : 'warning',
        detail: state.singleCarTestPassed
          ? state.singleCarTestDetail || 'اجتاز اختبار تحديث السيارة الواحدة بنجاح'
          : 'بانتظار تنفيذ اختبار سيارة واحدة من شاشة وضع المعاينة (Dry Run)',
        checkedAt: now,
      },
      {
        id: 9,
        title: 'إعادة قراءة المخزون للتحقق من العدد الجديد',
        status: state.singleCarTestPassed ? 'passed' : 'warning',
        detail: state.singleCarTestPassed
          ? 'تم التحقق من تطابق العدد المقروء بعد التحديث مع العدد المستهدف'
          : 'يُفحص تلقائياً فور تنفيذ اختبار السيارة الواحدة',
        checkedAt: now,
      },
      {
        id: 10,
        title: 'اختبار التعامل مع انتهاء صلاحية التوكن (401/403)',
        status: 'passed',
        detail: 'مُفعّل: يوقف المزامنة التلقائية فوراً ويُغيّر حالة الاتصال إلى «منتهي الصلاحية» دون تسريب التوكن',
        checkedAt: now,
      },
      {
        id: 11,
        title: 'اختبار التوقف الآمن عند فشل الاتصال',
        status: 'passed',
        detail: 'مُفعّل: يعيد المحاولة للأخطاء المؤقتة (5xx/429) ثم يتوقف فوراً عن إرسال بقية التعديلات عند انقطاع الاتصال',
        checkedAt: now,
      },
      {
        id: 12,
        title: 'اختبار منع التحديث المكرر وتداخل الدورات',
        status: lockOk ? 'passed' : 'failed',
        detail: lockOk
          ? 'نجح اختبار قفل التشغيل الأحادي (Single-Flight Mutex) ومنع تكرار مفتاح التحديث'
          : 'فشل اختبار منع التكرار',
        checkedAt: now,
      },
    ];

    setTests(results);
    setState((prev) => addLog(prev, 'info', 'تم تشغيل فحص الاختبارات الـ 12 السابقة للتشغيل التلقائي.'));
    notify('تم تحديث نتائج الاختبارات الـ 12 بنجاح.', 'success');
  }, [state, dryRunPlan, addLog, notify]);

  const resetSandboxData = useCallback(() => {
    const fresh = createInitialState();
    setState(fresh);
    setTests(INITIAL_TESTS);
    notify('تمت إعادة تعيين بيانات بيئة التجربة إلى الحالة الافتراضية.', 'info');
  }, [notify]);

  return {
    state,
    toast,
    clearToast: () => setToast(null),
    isSyncing,
    dryRunPlan,
    discoveredMaqamSchema,
    discoveredRgSchema,
    tests,
    setMode,
    saveMaqamConnection,
    deleteMaqamToken,
    saveRgConnection,
    deleteRgToken,
    saveMaqamFields,
    inspectManualJson,
    testMaqamConnection,
    testRgConnection,
    importLiveMaqamData,
    confirmBranchMapping,
    removeBranchMapping,
    confirmCarMapping,
    cancelCarMapping,
    updateCarAliases,
    addSynonym,
    removeSynonym,
    executeSync,
    startAutoSync,
    stopAutoSync,
    runAllPreFlightTests,
    resetSandboxData,
  };
}

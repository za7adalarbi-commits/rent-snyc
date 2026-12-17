// Maqam – Rental Gate Inventory Sync | Exact-Replacement Sync Engine & Storage Helpers

import {
  fetchAllMaqamInventory,
  fetchRentalGateInventory,
  updateRentalGateStockAndVerify,
  testMaqamConnection,
  testRentalGateConnection,
  sanitizeText,
} from './api.js';
import { DEFAULT_SYNONYMS } from './matching.js';
import { sendHeartbeatAndPullMappings, uploadSanitizedSyncReport } from './cloudBridge.js';

export const STORAGE_KEY = 'maqam_rg_sync_state_v1';

export const STATUS_AR = {
  updated: 'تم التحديث بنجاح',
  unchanged: 'لا يحتاج إلى تحديث',
  unmatched_car: 'سيارة غير مطابقة',
  unmatched_branch: 'فرع غير مطابق',
  connection_error: 'خطأ في الاتصال',
  auth_error: 'خطأ في التوثيق',
  skipped_safety: 'تم التخطي للحماية',
  rg_only_preserved: 'محمية (غير موجودة في المقام)',
};

export function createDefaultExtensionState() {
  return {
    cloudLink: {
      dashboardUrl: '',
      deviceKey: '',
      lastSyncedAt: null,
      status: 'unlinked',
      deviceName: '',
    },
    maqamConnection: {
      baseUrl: 'https://elmakam.net/api',
      endpointPath: '/cars/admin-filter/availability-count',
      authScheme: 'unverified',
      customHeaderName: 'Authorization',
      token: '',
      status: 'unconfigured',
      lastSuccessAt: null,
      lastError: null,
    },
    rgConnection: {
      baseUrl: 'https://api.rentalgate.net/api',
      endpointPath: '/cars/search',
      authScheme: 'unverified',
      customHeaderName: 'X-API-Key',
      token: '',
      status: 'unconfigured',
      lastSuccessAt: null,
      lastError: null,
    },
    maqamFields: {
      itemsPath: '',
      carIdField: '',
      carNameField: '',
      branchIdField: '',
      branchNameField: '',
      availableCountField: '',
      modelYearField: '',
      categoryField: '',
      totalPagesPath: '',
      confirmed: false,
    },
    rgEndpoints: {
      readInventoryPath: '/cars/search',
      readMethod: 'GET',
      readPageSize: 20,
      updateInventoryPath: '',
      updateMethod: 'PUT',
      updateBodyTemplate: '{"branchId":"{{branchId}}","carId":"{{carId}}","quantity":{{quantity}}}',
      itemsPath: '',
      carIdField: '',
      carNameField: '',
      branchIdField: '',
      branchNameField: '',
      quantityField: '',
      modelYearField: '',
      categoryField: '',
      docsConfirmed: false,
    },
    maqamBranches: [],
    rgBranches: [],
    maqamCars: [],
    rgCars: [],
    maqamInventory: [],
    rgInventory: [],
    branchMappings: [],
    carMappings: [],
    synonyms: DEFAULT_SYNONYMS,
    safeDiagnosticMode: true,
    autoSyncEnabled: false,
    syncInProgress: false,
    lastSyncAt: null,
    nextSyncAt: null,
    singleCarTestPassed: false,
    syncHistory: [],
    logs: [],
  };
}

export async function loadState() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const defaults = createDefaultExtensionState();
  return { ...defaults, ...(result[STORAGE_KEY] || {}) };
}

export async function saveState(state) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

export function appendLog(state, level, message) {
  const safeMsg = sanitizeText(message, [state.maqamConnection?.token, state.rgConnection?.token]);
  const logs = [
    { id: 'log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), timestamp: new Date().toISOString(), level, message: safeMsg },
    ...(state.logs || []),
  ].slice(0, 200);
  return { ...state, logs };
}

export function computeDryRun(state) {
  const branchMap = new Map();
  for (const bm of state.branchMappings || []) {
    if (bm.confirmed && bm.maqamBranchId && bm.rgBranchId) branchMap.set(bm.maqamBranchId, bm);
  }
  const carMap = new Map();
  for (const cm of state.carMappings || []) {
    if (cm.confirmed && cm.maqamCarId && cm.rgCarId) carMap.set(cm.maqamCarId, cm);
  }
  const rgIndex = new Map();
  for (const rec of state.rgInventory || []) {
    rgIndex.set(`${rec.branchId}::${rec.carId}`, rec);
  }

  const matchedRgKeys = new Set();
  const plan = [];

  for (const mRec of state.maqamInventory || []) {
    const bm = branchMap.get(mRec.branchId);
    const cm = carMap.get(mRec.carId);

    if (!bm) {
      plan.push({
        syncKey: `unmatched-branch::${mRec.branchId}::${mRec.carId}`,
        branchName: mRec.branchName,
        maqamCarName: mRec.carName,
        rgCarName: cm ? cm.rgCarName : '—',
        currentRgCount: null,
        maqamCount: mRec.availableCount,
        targetCount: null,
        diff: null,
        willUpdate: false,
        status: 'unmatched_branch',
        reason: 'الفرع غير مؤكد المطابقة',
      });
      continue;
    }
    if (!cm) {
      plan.push({
        syncKey: `unmatched-car::${mRec.branchId}::${mRec.carId}`,
        branchName: bm.rgBranchName,
        maqamCarName: mRec.carName,
        rgCarName: '—',
        currentRgCount: null,
        maqamCount: mRec.availableCount,
        targetCount: null,
        diff: null,
        willUpdate: false,
        status: 'unmatched_car',
        reason: 'السيارة غير مؤكدة المطابقة',
      });
      continue;
    }

    const key = `${bm.rgBranchId}::${cm.rgCarId}`;
    matchedRgKeys.add(key);
    const rgRec = rgIndex.get(key);
    const currentRgCount = rgRec ? rgRec.availableCount : 0;
    const targetCount = mRec.availableCount;
    const diff = targetCount - currentRgCount;

    if (diff === 0) {
      plan.push({
        syncKey: key,
        rgBranchId: bm.rgBranchId,
        rgCarId: cm.rgCarId,
        branchName: bm.rgBranchName,
        maqamCarName: mRec.carName,
        rgCarName: cm.rgCarName,
        currentRgCount,
        maqamCount: mRec.availableCount,
        targetCount,
        diff: 0,
        willUpdate: false,
        status: 'unchanged',
        reason: 'العدد متساوٍ بالفعل',
      });
      continue;
    }

    if (!state.rgEndpoints?.docsConfirmed || !state.rgEndpoints?.updateInventoryPath) {
      plan.push({
        syncKey: key,
        rgBranchId: bm.rgBranchId,
        rgCarId: cm.rgCarId,
        branchName: bm.rgBranchName,
        maqamCarName: mRec.carName,
        rgCarName: cm.rgCarName,
        currentRgCount,
        maqamCount: mRec.availableCount,
        targetCount,
        diff,
        willUpdate: false,
        status: 'skipped_safety',
        reason: 'واجهة تعديل المخزون في Rental Gate غير موثقة بعد',
      });
      continue;
    }

    plan.push({
      syncKey: key,
      rgBranchId: bm.rgBranchId,
      rgCarId: cm.rgCarId,
      branchName: bm.rgBranchName,
      maqamCarName: mRec.carName,
      rgCarName: cm.rgCarName,
      currentRgCount,
      maqamCount: mRec.availableCount,
      targetCount,
      diff,
      willUpdate: true,
      status: 'updated',
      reason: `استبدال العدد من ${currentRgCount} إلى ${targetCount}`,
    });
  }

  for (const rgRec of state.rgInventory || []) {
    const key = `${rgRec.branchId}::${rgRec.carId}`;
    if (!matchedRgKeys.has(key)) {
      plan.push({
        syncKey: `rg-only::${key}`,
        branchName: rgRec.branchName,
        maqamCarName: '— (غير موجودة في المقام)',
        rgCarName: rgRec.carName,
        currentRgCount: rgRec.availableCount,
        maqamCount: 0,
        targetCount: rgRec.availableCount,
        diff: 0,
        willUpdate: false,
        status: 'rg_only_preserved',
        reason: 'محمية دون تغيير أو تصفير',
      });
    }
  }

  return plan;
}

export async function runFullSyncCycle({ isDryRun = false, singleTargetKey = null } = {}) {
  let state = await loadState();
  if (state.syncInProgress) {
    return { ok: false, error: 'توجد عملية مزامنة قيد التنفيذ بالفعل — تم منع التداخل.' };
  }

  const startedAt = new Date().toISOString();
  state = { ...state, syncInProgress: true };
  await saveState(state);

  try {
    // Optional: Pull latest confirmed mappings & report status to Vercel Dashboard (zero tokens sent)
    const cloudSync = await sendHeartbeatAndPullMappings(state);
    if (cloudSync.ok && cloudSync.data) {
      if (Array.isArray(cloudSync.data.branchMappings) && cloudSync.data.branchMappings.length > 0) {
        state.branchMappings = cloudSync.data.branchMappings.map((b) => ({
          maqamBranchId: b.maqamBranchId ?? b.maqam_branch_id,
          maqamBranchName: b.maqamBranchName ?? b.maqam_branch_name,
          rgBranchId: b.rgBranchId ?? b.rg_branch_id,
          rgBranchName: b.rgBranchName ?? b.rg_branch_name,
          confirmed: true,
        }));
      }
      if (Array.isArray(cloudSync.data.carMappings) && cloudSync.data.carMappings.length > 0) {
        state.carMappings = cloudSync.data.carMappings.map((c) => ({
          maqamCarId: c.maqamCarId ?? c.maqam_car_id,
          maqamCarName: c.maqamCarName ?? c.maqam_car_name,
          rgCarId: c.rgCarId ?? c.rg_car_id,
          rgCarName: c.rgCarName ?? c.rg_car_name,
          confirmed: true,
        }));
      }
      state.cloudLink.lastSyncedAt = new Date().toISOString();
      state.cloudLink.status = 'linked';
    }

    // Safe Diagnostic Mode gate: block any PATCH/PUT write while safeDiagnosticMode is enabled
    if (!isDryRun && state.safeDiagnosticMode) {
      state = appendLog(
        state,
        'warning',
        'وضع التشخيص الآمن مفعّل (قراءة فقط): تم منع أي تعديل على المخزون بانتظار نجاح الاختبارات وموافقتك الصريحة.'
      );
      state = { ...state, syncInProgress: false };
      await saveState(state);
      return {
        ok: false,
        error:
          'وضع التشخيص الآمن مفعّل حالياً (قراءة فقط). أوقف وضع التشخيص بعد نجاح الاختبارات الفعلية وموافقتك الصريحة لتفعيل المزامنة.',
      };
    }

    // Safety gate: block batch updates before single-car verification succeeds
    if (!isDryRun && !singleTargetKey && !state.singleCarTestPassed) {
      state = appendLog(state, 'warning', 'تم إيقاف المزامنة الجماعية للحماية: يجب إتمام اختبار تحديث سيارة واحدة بنجاح أولاً.');
      state = { ...state, syncInProgress: false };
      await saveState(state);
      return { ok: false, error: 'يجب إتمام اختبار تحديث سيارة واحدة بموافقة المستخدم أولاً قبل المزامنة الجماعية.' };
    }

    // 0. Independent Pre-Flight Connection Check for EACH platform before reading/writing inventory
    // Guarantees zero inventory mutation if URL is invalid or either platform fails (400/401/403/404/429/500).
    const maqamPreflight = await testMaqamConnection(state.maqamConnection);
    if (!maqamPreflight.ok) {
      if (maqamPreflight.authExpired) {
        state.maqamConnection.status = 'expired';
        state.autoSyncEnabled = false;
        await chrome.alarms.clear('maqam_rg_auto_sync');
      } else {
        state.maqamConnection.status = 'error';
      }
      state.maqamConnection.lastError = maqamPreflight.error;
      state = appendLog(state, 'error', `فشل فحص الاتصال المستقل بالمقام قبل المزامنة (لم يتم تغيير أي مخزون): ${maqamPreflight.error}`);
      state = { ...state, syncInProgress: false };
      await saveState(state);
      return { ok: false, error: maqamPreflight.error };
    }
    state.maqamConnection.status = 'connected';
    state.maqamConnection.lastSuccessAt = new Date().toISOString();
    state.maqamConnection.lastError = null;

    const rgPreflight = await testRentalGateConnection(state.rgConnection, state.rgEndpoints);
    if (!rgPreflight.ok) {
      if (rgPreflight.authExpired) {
        state.rgConnection.status = 'expired';
        state.autoSyncEnabled = false;
        await chrome.alarms.clear('maqam_rg_auto_sync');
      } else {
        state.rgConnection.status = 'error';
      }
      state.rgConnection.lastError = rgPreflight.error;
      state = appendLog(state, 'error', `فشل فحص الاتصال المستقل بـ Rental Gate قبل المزامنة (لم يتم تغيير أي مخزون): ${rgPreflight.error}`);
      state = { ...state, syncInProgress: false };
      await saveState(state);
      return { ok: false, error: rgPreflight.error };
    }
    state.rgConnection.status = 'connected';
    state.rgConnection.lastSuccessAt = new Date().toISOString();
    state.rgConnection.lastError = null;

    // 1. Read all pages from Maqam (zero inventory changes until BOTH reads succeed)
    const maqamRes = await fetchAllMaqamInventory(state.maqamConnection, state.maqamFields);
    if (!maqamRes.ok) {
      if (maqamRes.authExpired) {
        state.maqamConnection.status = 'expired';
        state.autoSyncEnabled = false;
        await chrome.alarms.clear('maqam_rg_auto_sync');
      } else {
        state.maqamConnection.status = 'error';
      }
      state.maqamConnection.lastError = maqamRes.error;
      state = appendLog(state, 'error', `توقفت المزامنة بأمان دون تغيير المخزون: فشل قراءة المقام — ${maqamRes.error}`);
      state = { ...state, syncInProgress: false };
      await saveState(state);
      return { ok: false, error: maqamRes.error };
    }

    // 2. Read current inventory from Rental Gate
    const rgRes = await fetchRentalGateInventory(state.rgConnection, state.rgEndpoints);
    if (!rgRes.ok) {
      if (rgRes.authExpired) {
        state.rgConnection.status = 'expired';
        state.autoSyncEnabled = false;
        await chrome.alarms.clear('maqam_rg_auto_sync');
      } else {
        state.rgConnection.status = 'error';
      }
      state.rgConnection.lastError = rgRes.error;
      state = appendLog(state, 'error', `توقفت المزامنة بأمان دون تغيير المخزون: فشل قراءة Rental Gate — ${rgRes.error}`);
      state = { ...state, syncInProgress: false };
      await saveState(state);
      return { ok: false, error: rgRes.error };
    }

    // Only commit fetched snapshots once BOTH platforms succeeded cleanly
    state.maqamInventory = maqamRes.records;
    state.rgInventory = rgRes.records;

    const plan = computeDryRun(state);
    const processedKeys = new Set();
    const rows = [];

    for (const item of plan) {
      if (singleTargetKey && item.syncKey !== singleTargetKey) continue;

      if (isDryRun || !item.willUpdate) {
        rows.push({
          id: 'row-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          timestamp: new Date().toISOString(),
          branchName: item.branchName,
          maqamCarName: item.maqamCarName,
          rgCarName: item.rgCarName,
          previousRgCount: item.currentRgCount,
          newMaqamCount: item.maqamCount,
          diff: item.diff,
          status: item.status,
          failureReason: item.status === 'updated' ? null : item.reason,
          verifiedByReadBack: false,
        });
        continue;
      }

      // Duplicate-update prevention within same run
      if (processedKeys.has(item.syncKey)) continue;
      processedKeys.add(item.syncKey);

      const updateRes = await updateRentalGateStockAndVerify(state.rgConnection, state.rgEndpoints, {
        rgBranchId: item.rgBranchId,
        rgCarId: item.rgCarId,
        targetCount: item.targetCount,
      });

      if (!updateRes.ok) {
        rows.push({
          id: 'row-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          timestamp: new Date().toISOString(),
          branchName: item.branchName,
          maqamCarName: item.maqamCarName,
          rgCarName: item.rgCarName,
          previousRgCount: item.currentRgCount,
          newMaqamCount: item.maqamCount,
          diff: item.diff,
          status: updateRes.authExpired ? 'auth_error' : 'connection_error',
          failureReason: updateRes.error,
          verifiedByReadBack: false,
        });
        if (updateRes.authExpired) {
          state.rgConnection.status = 'expired';
          state.autoSyncEnabled = false;
          await chrome.alarms.clear('maqam_rg_auto_sync');
          state = appendLog(state, 'error', 'انتهت صلاحية توكن Rental Gate — تم إيقاف المزامنة التلقائية بأمان.');
          break; // Stop immediately on auth failure!
        }
        // Do not continue sending updates on connection failure
        state = appendLog(state, 'error', 'فشل الاتصال أثناء التحديث — تم إيقاف إرسال بقية الطلبات للحماية.');
        break;
      }

      rows.push({
        id: 'row-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        timestamp: new Date().toISOString(),
        branchName: item.branchName,
        maqamCarName: item.maqamCarName,
        rgCarName: item.rgCarName,
        previousRgCount: item.currentRgCount,
        newMaqamCount: item.maqamCount,
        diff: item.diff,
        status: 'updated',
        failureReason: null,
        verifiedByReadBack: true,
      });

      if (singleTargetKey) {
        state.singleCarTestPassed = true;
      }
    }

    const finishedAt = new Date().toISOString();
    const summary = {
      runId: 'run-' + Date.now(),
      startedAt,
      finishedAt,
      isDryRun,
      isSingleCarTest: Boolean(singleTargetKey),
      updatedCount: rows.filter((r) => r.status === 'updated').length,
      unchangedCount: rows.filter((r) => r.status === 'unchanged').length,
      unmatchedCarsCount: rows.filter((r) => r.status === 'unmatched_car').length,
      unmatchedBranchesCount: rows.filter((r) => r.status === 'unmatched_branch').length,
      errorCount: rows.filter((r) => r.status === 'connection_error' || r.status === 'auth_error').length,
      rows,
    };

    state.lastSyncAt = finishedAt;
    state.syncHistory = [summary, ...(state.syncHistory || [])].slice(0, 50);
    await uploadSanitizedSyncReport(state, summary);
    await sendHeartbeatAndPullMappings(state);
    state = appendLog(
      state,
      summary.errorCount > 0 ? 'warning' : 'success',
      `اكتملت العملية (${isDryRun ? 'معاينة' : singleTargetKey ? 'اختبار سيارة واحدة' : 'مزامنة فعلية'}): تم تحديث ${summary.updatedCount} · بدون تغيير ${summary.unchangedCount} · أخطاء ${summary.errorCount}`
    );
    state.syncInProgress = false;
    await saveState(state);
    return { ok: true, summary };
  } catch (err) {
    state = appendLog(state, 'error', 'خطأ غير متوقع أثناء المزامنة: ' + (err?.message || String(err)));
    state.syncInProgress = false;
    await saveState(state);
    return { ok: false, error: err?.message || String(err) };
  }
}

import type {
  BranchMapping,
  CarMapping,
  CarMappingStatus,
  DataSourceProvenance,
  DryRunItem,
  InventoryComparisonRow,
  InventoryRecord,
  SyncAuditChange,
  SyncReportRow,
  SyncRowStatus,
} from './types';

/**
 * Masks any API token so it is never displayed in full or leaked in logs/reports.
 */
export function maskToken(token: string): string {
  const clean = (token || '').trim();
  if (!clean) return 'غير مُدخل';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
}

/**
 * Sanitizes any log or error string to ensure raw tokens never appear inside it.
 */
export function sanitizeMessage(message: string, secrets: string[]): string {
  let safe = message;
  for (const secret of secrets) {
    const trimmed = (secret || '').trim();
    if (trimmed.length >= 6) {
      safe = safe.split(trimmed).join('[REDACTED_TOKEN]');
    }
  }
  // Strip common Bearer/Token/Cookie header patterns and JWTs
  safe = safe
    .replace(/(Bearer|Token)\s+[A-Za-z0-9._\-+/=]{12,}/gi, '$1 [REDACTED_TOKEN]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[REDACTED_JWT]')
    .replace(/(Cookie|Set-Cookie|X-API-Key)\s*[:=]\s*[^\s;]+/gi, '$1: [REDACTED]');
  return safe;
}

/**
 * Builds the primary composite sync key: confirmed branch mapping + confirmed car mapping.
 */
export function buildSyncKey(rgBranchId: string, rgCarId: string): string {
  return `${rgBranchId.trim()}::${rgCarId.trim()}`;
}

export interface ComputeDryRunInput {
  maqamInventory: InventoryRecord[];
  rgInventory: InventoryRecord[];
  branchMappings: BranchMapping[];
  carMappings: CarMapping[];
  rgWriteConfigured: boolean;
}

/**
 * Computes the complete Dry Run preview plan with strict inventory safety rules:
 * - Exact replacement (targetCount = maqam.availableCount, never adding diff).
 * - Never updates unconfirmed, rejected, or conflicted branches/cars.
 * - Never updates if count is already equal.
 * - Never zeroes or deletes Rental Gate cars absent from Maqam (explicitly marked rg_only_preserved).
 * - Marks items skipped_safety when Rental Gate write endpoint/docs are not confirmed.
 */
export function computeDryRunPlan(input: ComputeDryRunInput): DryRunItem[] {
  const {
    maqamInventory,
    rgInventory,
    branchMappings,
    carMappings,
    rgWriteConfigured,
  } = input;

  const confirmedBranchByMaqamId = new Map<string, BranchMapping>();
  for (const bm of branchMappings) {
    if (bm.confirmed && bm.maqamBranchId && bm.rgBranchId) {
      confirmedBranchByMaqamId.set(bm.maqamBranchId, bm);
    }
  }

  // Detect duplicate target RG car conflicts before allowing any update
  const rgCarClaimCounts = new Map<string, number>();
  for (const cm of carMappings) {
    if (cm.rgCarId && !cm.rejected) {
      rgCarClaimCounts.set(cm.rgCarId, (rgCarClaimCounts.get(cm.rgCarId) ?? 0) + 1);
    }
  }

  const confirmedCarByMaqamId = new Map<string, CarMapping>();
  for (const cm of carMappings) {
    const hasConflict =
      cm.status === 'Conflict' || (cm.rgCarId ? (rgCarClaimCounts.get(cm.rgCarId) ?? 0) > 1 : false);
    if (cm.confirmed && !cm.rejected && !hasConflict && cm.maqamCarId && cm.rgCarId) {
      confirmedCarByMaqamId.set(cm.maqamCarId, cm);
    }
  }

  // Index Rental Gate inventory by composite key
  const rgIndex = new Map<string, InventoryRecord>();
  for (const rec of rgInventory) {
    rgIndex.set(buildSyncKey(rec.branchId, rec.carId), rec);
  }

  const matchedRgKeys = new Set<string>();
  const items: DryRunItem[] = [];

  for (const mRec of maqamInventory) {
    const branchMap = confirmedBranchByMaqamId.get(mRec.branchId);
    const carMap = confirmedCarByMaqamId.get(mRec.carId);

    if (!branchMap) {
      items.push({
        syncKey: `unmatched-branch::${mRec.branchId}::${mRec.carId}`,
        maqamBranchId: mRec.branchId,
        maqamBranchName: mRec.branchName,
        rgBranchId: null,
        rgBranchName: null,
        maqamCarId: mRec.carId,
        maqamCarName: mRec.carName,
        rgCarId: carMap?.rgCarId ?? null,
        rgCarName: carMap?.rgCarName ?? null,
        currentRgCount: null,
        maqamCount: mRec.availableCount,
        targetCount: null,
        diff: null,
        willUpdate: false,
        status: 'unmatched_branch',
        reason: 'الفرع غير مطابق بشكل مؤكد — تم الاستبعاد للحماية',
      });
      continue;
    }

    if (!carMap) {
      items.push({
        syncKey: `unmatched-car::${mRec.branchId}::${mRec.carId}`,
        maqamBranchId: mRec.branchId,
        maqamBranchName: mRec.branchName,
        rgBranchId: branchMap.rgBranchId,
        rgBranchName: branchMap.rgBranchName,
        maqamCarId: mRec.carId,
        maqamCarName: mRec.carName,
        rgCarId: null,
        rgCarName: null,
        currentRgCount: null,
        maqamCount: mRec.availableCount,
        targetCount: null,
        diff: null,
        willUpdate: false,
        status: 'unmatched_car',
        reason: 'السيارة غير مطابقة بشكل مؤكد أو بها تعارض — تم الاستبعاد للحماية',
      });
      continue;
    }

    const syncKey = buildSyncKey(branchMap.rgBranchId, carMap.rgCarId);
    matchedRgKeys.add(syncKey);
    const rgRec = rgIndex.get(syncKey);
    const currentRgCount = rgRec ? rgRec.availableCount : 0;

    if (!Number.isInteger(mRec.availableCount) || mRec.availableCount < 0) {
      items.push({
        syncKey,
        maqamBranchId: mRec.branchId,
        maqamBranchName: mRec.branchName,
        rgBranchId: branchMap.rgBranchId,
        rgBranchName: branchMap.rgBranchName,
        maqamCarId: mRec.carId,
        maqamCarName: mRec.carName,
        rgCarId: carMap.rgCarId,
        rgCarName: carMap.rgCarName,
        currentRgCount,
        maqamCount: mRec.availableCount,
        targetCount: null,
        diff: null,
        willUpdate: false,
        status: 'skipped_safety',
        reason: 'قيمة العدد غير صالحة في بيانات المقام',
      });
      continue;
    }

    const targetCount = mRec.availableCount; // Exact replacement, never adding delta!
    const diff = targetCount - currentRgCount;

    if (diff === 0) {
      items.push({
        syncKey,
        maqamBranchId: mRec.branchId,
        maqamBranchName: mRec.branchName,
        rgBranchId: branchMap.rgBranchId,
        rgBranchName: branchMap.rgBranchName,
        maqamCarId: mRec.carId,
        maqamCarName: mRec.carName,
        rgCarId: carMap.rgCarId,
        rgCarName: carMap.rgCarName,
        currentRgCount,
        maqamCount: mRec.availableCount,
        targetCount,
        diff: 0,
        willUpdate: false,
        status: 'unchanged',
        reason: 'العدد متطابق بالفعل في النظامين',
      });
      continue;
    }

    if (!rgWriteConfigured) {
      items.push({
        syncKey,
        maqamBranchId: mRec.branchId,
        maqamBranchName: mRec.branchName,
        rgBranchId: branchMap.rgBranchId,
        rgBranchName: branchMap.rgBranchName,
        maqamCarId: mRec.carId,
        maqamCarName: mRec.carName,
        rgCarId: carMap.rgCarId,
        rgCarName: carMap.rgCarName,
        currentRgCount,
        maqamCount: mRec.availableCount,
        targetCount,
        diff,
        willUpdate: false,
        status: 'skipped_safety',
        reason: 'واجهة تعديل المخزون في Rental Gate لم يتم توثيقها وتأكيدها بعد',
      });
      continue;
    }

    items.push({
      syncKey,
      maqamBranchId: mRec.branchId,
      maqamBranchName: mRec.branchName,
      rgBranchId: branchMap.rgBranchId,
      rgBranchName: branchMap.rgBranchName,
      maqamCarId: mRec.carId,
      maqamCarName: mRec.carName,
      rgCarId: carMap.rgCarId,
      rgCarName: carMap.rgCarName,
      currentRgCount,
      maqamCount: mRec.availableCount,
      targetCount,
      diff,
      willUpdate: true,
      status: 'updated',
      reason: `سيتم استبدال العدد من ${currentRgCount} إلى ${targetCount}`,
    });
  }

  // Explicitly preserve Rental Gate cars not present in Maqam (NEVER delete or zero!)
  for (const rgRec of rgInventory) {
    const key = buildSyncKey(rgRec.branchId, rgRec.carId);
    if (!matchedRgKeys.has(key)) {
      items.push({
        syncKey: `rg-only::${key}`,
        maqamBranchId: '',
        maqamBranchName: rgRec.branchName,
        rgBranchId: rgRec.branchId,
        rgBranchName: rgRec.branchName,
        maqamCarId: '',
        maqamCarName: '— (غير موجودة في المقام)',
        rgCarId: rgRec.carId,
        rgCarName: rgRec.carName,
        currentRgCount: rgRec.availableCount,
        maqamCount: 0,
        targetCount: rgRec.availableCount,
        diff: 0,
        willUpdate: false,
        status: 'rg_only_preserved',
        reason: 'محمية دون تغيير — لا يتم حذف أو تصفير سيارات Rental Gate غير الموجودة في المقام',
      });
    }
  }

  return items;
}

/**
 * Phase 5: Inventory Comparison Engine
 * Builds side-by-side comparison rows showing source & target names, branches,
 * current stocks, stock difference, last updated timestamp, mapping status, and proposed action.
 */
export function buildInventoryComparisonRows(input: {
  maqamInventory: InventoryRecord[];
  rgInventory: InventoryRecord[];
  branchMappings: BranchMapping[];
  carMappings: CarMapping[];
  rgWriteConfigured: boolean;
}): InventoryComparisonRow[] {
  const { maqamInventory, rgInventory, branchMappings, carMappings, rgWriteConfigured } = input;

  const branchByMaqamId = new Map(branchMappings.map((b) => [b.maqamBranchId, b]));
  const carByMaqamId = new Map(carMappings.map((c) => [c.maqamCarId, c]));
  const rgClaimCounts = new Map<string, number>();
  for (const cm of carMappings) {
    if (cm.rgCarId && !cm.rejected) {
      rgClaimCounts.set(cm.rgCarId, (rgClaimCounts.get(cm.rgCarId) ?? 0) + 1);
    }
  }

  const rgIndex = new Map<string, InventoryRecord>();
  for (const rec of rgInventory) {
    rgIndex.set(buildSyncKey(rec.branchId, rec.carId), rec);
  }

  return maqamInventory.map((mRec) => {
    const bMap = branchByMaqamId.get(mRec.branchId) ?? null;
    const cMap = carByMaqamId.get(mRec.carId) ?? null;
    const branchConfirmed = Boolean(bMap?.confirmed && bMap.rgBranchId);

    const hasConflict = Boolean(
      cMap &&
        !cMap.rejected &&
        (cMap.status === 'Conflict' || (cMap.rgCarId && (rgClaimCounts.get(cMap.rgCarId) ?? 0) > 1))
    );

    let mappingStatus: CarMappingStatus = 'Unmatched';
    if (cMap) {
      if (cMap.rejected) mappingStatus = 'Unmatched';
      else if (hasConflict) mappingStatus = 'Conflict';
      else if (cMap.confirmed) mappingStatus = 'Matched';
      else mappingStatus = cMap.status ?? 'Needs Review';
    }

    const carConfirmed = mappingStatus === 'Matched';
    const rgRec =
      bMap?.rgBranchId && cMap?.rgCarId
        ? rgIndex.get(buildSyncKey(bMap.rgBranchId, cMap.rgCarId)) ?? null
        : null;

    const targetStock = branchConfirmed && carConfirmed ? (rgRec ? rgRec.availableCount : 0) : null;
    const stockDiff = targetStock !== null ? mRec.availableCount - targetStock : null;

    let proposedAction: InventoryComparisonRow['proposedAction'] = 'blocked_unconfirmed';
    let proposedReason = 'بانتظار اعتماد مطابقة الفرع والسيارة قبل أي تغيير';

    if (branchConfirmed && carConfirmed) {
      if (stockDiff === 0) {
        proposedAction = 'no_change';
        proposedReason = 'المخزون متطابق تماماً ولا يلزم أي تعديل';
      } else if (!rgWriteConfigured) {
        proposedAction = 'blocked_write_unconfirmed';
        proposedReason = `فرق مقترح (${stockDiff! > 0 ? `+${stockDiff}` : stockDiff}) — موقوف حتى توثيق مسار التعديل في Rental Gate`;
      } else {
        proposedAction = 'update';
        proposedReason = `تحديث مقترح: من ${targetStock} إلى ${mRec.availableCount}`;
      }
    } else if (!branchConfirmed) {
      proposedReason = 'الفرع غير معتمد في جدول مطابقة الفروع';
    } else if (mappingStatus === 'Conflict') {
      proposedReason = 'يوجد تعارض في مطابقة السيارة — موقوف تلقائياً للحماية';
    } else {
      proposedReason = `حالة المطابقة (${mappingStatus}) — يتطلب اعتماداً يدوياً`;
    }

    const dataSource: DataSourceProvenance = mRec.dataSource ?? 'preview_seed';

    return {
      comparisonKey: `${mRec.branchId}::${mRec.carId}`,
      maqamCarId: mRec.carId,
      maqamCarName: mRec.carName,
      rgCarId: cMap?.rgCarId ?? null,
      rgCarName: cMap?.rgCarName ?? null,
      maqamBranchId: mRec.branchId,
      maqamBranchName: mRec.branchName,
      rgBranchId: bMap?.rgBranchId ?? null,
      rgBranchName: bMap?.rgBranchName ?? null,
      sourceStock: mRec.availableCount,
      targetStock,
      stockDiff,
      lastUpdatedAt: mRec.updatedAt ?? rgRec?.updatedAt ?? null,
      mappingStatus,
      branchConfirmed,
      carConfirmed,
      proposedAction,
      proposedReason,
      dataSource,
    };
  });
}

/**
 * Phase 7: Incremental sync helper.
 * Filters inventory records updated at or after `sinceIso` when `updatedAt` timestamps are present.
 * Falls back safely to full dataset if source records do not expose `updatedAt`.
 */
export function filterIncrementalInventory(
  records: InventoryRecord[],
  sinceIso: string | null
): { records: InventoryRecord[]; mode: 'incremental' | 'full' } {
  if (!sinceIso) return { records, mode: 'full' };
  const sinceMs = Date.parse(sinceIso);
  if (Number.isNaN(sinceMs)) return { records, mode: 'full' };
  const hasTimestamps = records.some((r) => Boolean(r.updatedAt));
  if (!hasTimestamps) return { records, mode: 'full' };
  const filtered = records.filter((r) => {
    if (!r.updatedAt) return true;
    const recMs = Date.parse(r.updatedAt);
    return Number.isNaN(recMs) || recMs >= sinceMs;
  });
  return { records: filtered, mode: 'incremental' };
}

/**
 * Phase 8: Rollback / Restore helper.
 * Restores `oldValue` for the selected recorded audit changes without deleting records
 * or touching bookings/customers.
 */
export function applyRollbackToInventory(
  currentRgInventory: InventoryRecord[],
  changesToRestore: SyncAuditChange[]
): {
  restoredInventory: InventoryRecord[];
  restoredCount: number;
  restoredIds: string[];
} {
  const activeChanges = changesToRestore.filter((c) => !c.rolledBack);
  if (activeChanges.length === 0) {
    return { restoredInventory: currentRgInventory, restoredCount: 0, restoredIds: [] };
  }

  const restoreMap = new Map<string, SyncAuditChange>();
  for (const ch of activeChanges) {
    restoreMap.set(buildSyncKey(ch.branchId, ch.carId), ch);
  }

  const restoredIds: string[] = [];
  const nextInventory = currentRgInventory.map((rec) => {
    const key = buildSyncKey(rec.branchId, rec.carId);
    const ch = restoreMap.get(key);
    if (!ch) return rec;
    restoredIds.push(ch.id);
    return {
      ...rec,
      availableCount: ch.oldValue,
      updatedAt: new Date().toISOString(),
    };
  });

  return {
    restoredInventory: nextInventory,
    restoredCount: restoredIds.length,
    restoredIds,
  };
}

/**
 * Prevents duplicate / overlapping execution using a single-flight mutex + cycle idempotency map.
 */
export class SyncExecutionGuard {
  private running = false;
  private processedKeys = new Set<string>();

  public isRunning(): boolean {
    return this.running;
  }

  public acquireRun(): boolean {
    if (this.running) return false;
    this.running = true;
    this.processedKeys.clear();
    return true;
  }

  public markKeyIfNew(syncKey: string, targetCount: number): boolean {
    const token = `${syncKey}::${targetCount}`;
    if (this.processedKeys.has(token)) return false;
    this.processedKeys.add(token);
    return true;
  }

  public releaseRun(): void {
    this.running = false;
    this.processedKeys.clear();
  }
}

/**
 * Verifies post-update read-back value matches expected count exactly.
 */
export function verifyReadBackCount(expectedCount: number, readBackCount: number | null): {
  verified: boolean;
  reason: string | null;
} {
  if (readBackCount === null || Number.isNaN(readBackCount)) {
    return {
      verified: false,
      reason: 'تعذر قراءة العدد بعد التحديث للتحقق من نجاح العملية',
    };
  }
  if (readBackCount !== expectedCount) {
    return {
      verified: false,
      reason: `فشل التحقق بعد التحديث: العدد المتوقع (${expectedCount}) لا يطابق العدد الفعلي المقروء (${readBackCount})`,
    };
  }
  return { verified: true, reason: null };
}

export const STATUS_LABELS_AR: Record<SyncRowStatus, string> = {
  updated: 'تم التحديث بنجاح',
  unchanged: 'لا يحتاج إلى تحديث',
  unmatched_car: 'سيارة غير مطابقة',
  unmatched_branch: 'فرع غير مطابق',
  connection_error: 'خطأ في الاتصال',
  auth_error: 'خطأ في التوثيق',
  skipped_safety: 'تم التخطي للحماية',
  rg_only_preserved: 'محمية (غير موجودة في المقام)',
};

export const CAR_MAPPING_STATUS_AR: Record<CarMappingStatus, string> = {
  Matched: 'مطابقة مؤكدة (Matched)',
  Unmatched: 'غير مطابقة (Unmatched)',
  'Possible Match': 'تطابق محتمل (Possible Match)',
  Conflict: 'تعارض (Conflict)',
  'Needs Review': 'تحتاج مراجعة (Needs Review)',
};

export function summarizeReportRows(rows: SyncReportRow[]) {
  return {
    updatedCount: rows.filter((r) => r.status === 'updated').length,
    unchangedCount: rows.filter((r) => r.status === 'unchanged').length,
    unmatchedCarsCount: rows.filter((r) => r.status === 'unmatched_car').length,
    unmatchedBranchesCount: rows.filter((r) => r.status === 'unmatched_branch').length,
    errorCount: rows.filter(
      (r) => r.status === 'connection_error' || r.status === 'auth_error'
    ).length,
    skippedSafetyCount: rows.filter(
      (r) => r.status === 'skipped_safety' || r.status === 'rg_only_preserved'
    ).length,
  };
}

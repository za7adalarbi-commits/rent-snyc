import type {
  BranchMapping,
  CarMapping,
  DryRunItem,
  InventoryRecord,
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
  // Also strip common Bearer/Token header patterns
  safe = safe.replace(/(Bearer|Token)\s+[A-Za-z0-9._\-+/=]{12,}/gi, '$1 [REDACTED_TOKEN]');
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
 * - Never updates unconfirmed branches or unconfirmed cars.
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

  const confirmedCarByMaqamId = new Map<string, CarMapping>();
  for (const cm of carMappings) {
    if (cm.confirmed && cm.maqamCarId && cm.rgCarId) {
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
        reason: 'السيارة غير مطابقة بشكل مؤكد — تم الاستبعاد للحماية',
      });
      continue;
    }

    const syncKey = buildSyncKey(branchMap.rgBranchId, carMap.rgCarId);
    matchedRgKeys.add(syncKey);
    const rgRec = rgIndex.get(syncKey);
    const currentRgCount = rgRec ? rgRec.availableCount : 0;

    // Validate Maqam count is non-negative integer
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

/**
 * Phase 12 & 13: Safe Inventory Update Engine & Real External Rollback.
 *
 * Strict 8-Point Pre-Update Safety Verification:
 *  1. Authentication configured & scheme verified
 *  2. Validated HTTPS Endpoint URL (no /api/api, no method in path, allowlisted host)
 *  3. Validated HTTP Method (PATCH / PUT / POST explicitly confirmed)
 *  4. Validated JSON Payload (e.g. {"newStock": N} for PATCH /company-car-branches/{id}/edit-stock)
 *  5. Validated Car & Branch Record ID (e.g. companyCarBranchId)
 *  6. Confirmed Car & Branch Mapping (never unconfirmed or conflicted)
 *  7. Known Current Stock Value (Old Value recorded before update)
 *  8. Explicit User Approval flag (`userApproved: true`)
 *
 * After Update:
 * - Executes the write request -> immediately reads back current stock -> verifies target value ->
 *   records Old Value, New Value, Operation ID, Platform, Record ID, User ID, and Timestamp.
 *
 * Real Rollback:
 * - Attempts real external API restore back to Old Value + read-back verification.
 * - NEVER claims external Rollback succeeded if only local audit log changed or if external API failed!
 */

import crypto from 'node:crypto';
import type { PlatformId, SyncAuditChange } from '../core/types';
import {
  buildValidatedApiUrl,
  classifyHttpStatusError,
  sanitizeDiagnosticText,
} from '../core/urlBuilder';
import {
  type ServerAuthConfig,
  buildSafeRequestHeaders,
  inspectPaginatedPayload,
} from '../core/diagnosticProbe';
import { validateTokenFormat } from './authManager';

export const DEFAULT_RG_OBSERVED_UPDATE_PATH = '/company-car-branches/{id}/edit-stock';
export const DEFAULT_RG_OBSERVED_UPDATE_METHOD = 'PATCH' as const;
export const DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE = '{"newStock": {{newStock}}}';

export interface SafeInventoryUpdateChecklist {
  authVerified: boolean;
  endpointValid: boolean;
  methodValid: boolean;
  payloadValid: boolean;
  recordIdValid: boolean;
  mappingConfirmed: boolean;
  currentValueKnown: boolean;
  userApproved: boolean;
  failures: string[];
}

export interface SafeInventoryUpdateParams {
  service: PlatformId;
  baseUrl: string;
  updatePath: string;
  updateMethod: 'PATCH' | 'PUT' | 'POST';
  payloadTemplate?: string;
  readVerifyPath: string;
  recordId: string; // e.g. companyCarBranchId
  branchId: string;
  branchName: string;
  carId: string;
  carName: string;
  oldValue: number;
  newValue: number;
  mappingConfirmed: boolean;
  writeContractConfirmed: boolean;
  userApproved: boolean;
  userId: string;
  runId: string;
  auth: ServerAuthConfig;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface SafeInventoryUpdateOutcome {
  ok: boolean;
  operationId: string;
  checklist: SafeInventoryUpdateChecklist;
  validatedUpdateUrl: string | null;
  httpStatus: number | null;
  verifiedByReadBack: boolean;
  readBackValue: number | null;
  auditChange: SyncAuditChange | null;
  error: string | null;
  timestamp: string;
}

export interface ExternalRollbackParams {
  auditChange: SyncAuditChange;
  baseUrl: string;
  updatePath: string;
  updateMethod: 'PATCH' | 'PUT' | 'POST';
  payloadTemplate?: string;
  readVerifyPath: string;
  writeContractConfirmed: boolean;
  auth: ServerAuthConfig;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ExternalRollbackOutcome {
  ok: boolean;
  externalRestored: boolean;
  externalVerified: boolean;
  httpStatus: number | null;
  readBackValue: number | null;
  message: string;
  timestamp: string;
}

export function buildUpdatePayloadJson(
  template: string | undefined,
  vars: { newStock: number; quantity: number; branchId: string; carId: string; recordId: string }
): { ok: true; body: string; parsed: Record<string, unknown> } | { ok: false; error: string } {
  const raw = (template || DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE).trim();
  if (!raw) {
    const fallback = { newStock: vars.newStock };
    return { ok: true, body: JSON.stringify(fallback), parsed: fallback };
  }

  const substituted = raw
    .replace(/\{\{\s*newStock\s*\}\}/g, String(vars.newStock))
    .replace(/\{\{\s*quantity\s*\}\}/g, String(vars.quantity))
    .replace(/\{\{\s*branchId\s*\}\}/g, vars.branchId)
    .replace(/\{\{\s*carId\s*\}\}/g, vars.carId)
    .replace(/\{\{\s*id\s*\}\}/g, vars.recordId);

  try {
    const parsed = JSON.parse(substituted) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'يجب أن يكون Payload كائن JSON صالحاً مثل {"newStock": 0}.' };
    }
    return { ok: true, body: JSON.stringify(parsed), parsed };
  } catch {
    return { ok: false, error: 'صيغة JSON في Request Payload غير صالحة.' };
  }
}

export function evaluateEightPointChecklist(
  params: SafeInventoryUpdateParams
): { checklist: SafeInventoryUpdateChecklist; validatedUrl: string | null; payloadBody: string | null } {
  const failures: string[] = [];

  // 1. Auth verified
  const formatCheck = validateTokenFormat(params.auth.token, params.auth.scheme);
  const authVerified =
    Boolean(params.auth.token || params.auth.cookie) &&
    params.auth.scheme !== 'none' &&
    params.auth.scheme !== 'unverified' &&
    formatCheck.valid;
  if (!authVerified) {
    failures.push('1. المصادقة غير مهيأة أو آلية المصادقة غير مؤكدة على الخادم.');
  }

  // 2. Endpoint valid
  const built = buildValidatedApiUrl({
    service: params.service,
    baseUrl: params.baseUrl,
    method: params.updateMethod,
    endpointPath: params.updatePath,
    pathParams: {
      id: params.recordId,
      branchId: params.branchId,
      carId: params.carId,
    },
  });
  const endpointValid = built.ok && params.writeContractConfirmed;
  if (!built.ok) {
    failures.push(`2. مسار التعديل غير صالح: ${built.error}`);
  } else if (!params.writeContractConfirmed) {
    failures.push('2. لم يتم تأكيد عقد API التعديل (Contract Confirmed) بعد.');
  }

  // 3. HTTP Method valid
  const methodValid = ['PATCH', 'PUT', 'POST'].includes(params.updateMethod);
  if (!methodValid) {
    failures.push('3. طريقة HTTP للتعديل غير مدعومة (يجب أن تكون PATCH أو PUT أو POST).');
  }

  // 4. Payload valid
  const safeNewVal = Number.isFinite(params.newValue) && params.newValue >= 0 ? Math.round(params.newValue) : -1;
  const payloadRes = buildUpdatePayloadJson(params.payloadTemplate, {
    newStock: safeNewVal,
    quantity: safeNewVal,
    branchId: params.branchId,
    carId: params.carId,
    recordId: params.recordId,
  });
  const payloadValid = safeNewVal >= 0 && payloadRes.ok;
  if (!payloadValid) {
    failures.push(`4. صيغة Payload أو قيمة المخزون الجديدة غير صالحة: ${payloadRes.ok ? 'قيمة سالبة' : payloadRes.error}`);
  }

  // 5. Record & Car/Branch ID valid
  const recordIdValid = Boolean(params.recordId?.trim() && params.branchId?.trim() && params.carId?.trim());
  if (!recordIdValid) {
    failures.push('5. معرف سجل السيارة أو الفرع غير مكتمل.');
  }

  // 6. Mapping confirmed
  const mappingConfirmed = Boolean(params.mappingConfirmed);
  if (!mappingConfirmed) {
    failures.push('6. مطابقة السيارة أو الفرع غير مؤكدة — يُمنع تحديث السجلات غير المؤكدة.');
  }

  // 7. Current value known
  const currentValueKnown = Number.isFinite(params.oldValue) && params.oldValue >= 0;
  if (!currentValueKnown) {
    failures.push('7. القيمة الحالية للمخزون (Old Value) غير معروفة.');
  }

  // 8. Explicit User Approval
  const userApproved = Boolean(params.userApproved);
  if (!userApproved) {
    failures.push('8. لم يتم منح موافقة المستخدم الصريحة بعد معاينة التغييرات.');
  }

  return {
    checklist: {
      authVerified,
      endpointValid,
      methodValid,
      payloadValid,
      recordIdValid,
      mappingConfirmed,
      currentValueKnown,
      userApproved,
      failures,
    },
    validatedUrl: built.ok ? built.url : null,
    payloadBody: payloadRes.ok ? payloadRes.body : null,
  };
}

async function readBackRecordStock(params: {
  service: PlatformId;
  baseUrl: string;
  readVerifyPath: string;
  recordId: string;
  carId: string;
  branchId: string;
  headers: Record<string, string>;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}): Promise<{ ok: boolean; stock: number | null }> {
  const builtRead = buildValidatedApiUrl({
    service: params.service,
    baseUrl: params.baseUrl,
    method: 'GET',
    endpointPath: params.readVerifyPath,
    queryParams: { page: 0, size: 50 },
  });
  if (!builtRead.ok) return { ok: false, stock: null };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);
  try {
    const res = await params.fetchImpl(builtRead.url, {
      method: 'GET',
      headers: params.headers,
      signal: controller.signal,
      redirect: 'manual',
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, stock: null };
    const json = await res.json().catch(() => null);
    const pageInfo = inspectPaginatedPayload(json);

    for (const item of pageInfo.items) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const itemIds = [obj.id, obj.ccbId, obj.ccId, obj.companyCarBranchId, obj.carId, obj.car_id]
        .filter((v) => v !== undefined && v !== null)
        .map((v) => String(v));
      if (itemIds.includes(params.recordId) || itemIds.includes(params.carId)) {
        const stockRaw =
          obj.newStock ??
          obj.numberOfCars ??
          obj.currentStock ??
          obj.stock ??
          obj.availableCount ??
          obj.quantity ??
          obj.count;
        if (stockRaw !== undefined && stockRaw !== null && Number.isFinite(Number(stockRaw))) {
          return { ok: true, stock: Math.round(Number(stockRaw)) };
        }
      }
    }
    return { ok: false, stock: null };
  } catch {
    clearTimeout(timer);
    return { ok: false, stock: null };
  }
}

/**
 * Executes a single verified, user-approved external inventory stock update + read-back verification.
 */
export async function executeSafeInventoryUpdate(
  params: SafeInventoryUpdateParams
): Promise<SafeInventoryUpdateOutcome> {
  const timestamp = new Date().toISOString();
  const operationId = `op-${crypto.randomUUID()}`;
  const fetchImpl = params.fetchImpl ?? fetch;
  const timeoutMs = Math.max(2000, Math.min(15000, params.timeoutMs ?? 9000));

  const { checklist, validatedUrl, payloadBody } = evaluateEightPointChecklist(params);
  if (checklist.failures.length > 0 || !validatedUrl || !payloadBody) {
    return {
      ok: false,
      operationId,
      checklist,
      validatedUpdateUrl: validatedUrl,
      httpStatus: null,
      verifiedByReadBack: false,
      readBackValue: null,
      auditChange: null,
      error: `تم إيقاف التحديث قبل الإرسال لعدم استيفاء شروط الأمان الـ 8: ${checklist.failures.join(' | ')}`,
      timestamp,
    };
  }

  const { headers, secrets } = buildSafeRequestHeaders(params.service, params.auth);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(validatedUrl, {
      method: params.updateMethod,
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: payloadBody,
      signal: controller.signal,
      redirect: 'manual',
    });
    clearTimeout(timer);

    const text = await res.text().catch(() => '');
    if (!res.ok) {
      const diag = classifyHttpStatusError({
        service: params.service,
        method: params.updateMethod,
        endpoint: validatedUrl,
        status: res.status,
        contentType: res.headers.get('content-type') || '',
        serverDetail: text.slice(0, 220),
        secrets,
      });
      return {
        ok: false,
        operationId,
        checklist,
        validatedUpdateUrl: validatedUrl,
        httpStatus: res.status,
        verifiedByReadBack: false,
        readBackValue: null,
        auditChange: null,
        error: diag.message,
        timestamp,
      };
    }

    // Immediate read-back verification
    const readBack = await readBackRecordStock({
      service: params.service,
      baseUrl: params.baseUrl,
      readVerifyPath: params.readVerifyPath,
      recordId: params.recordId,
      carId: params.carId,
      branchId: params.branchId,
      headers,
      timeoutMs,
      fetchImpl,
    });

    const verifiedByReadBack = readBack.ok && readBack.stock === Math.round(params.newValue);

    const auditChange: SyncAuditChange = {
      id: `aud-${crypto.randomUUID()}`,
      operationId,
      runId: params.runId,
      recordedAt: timestamp,
      platform: params.service,
      recordId: params.recordId,
      userId: params.userId,
      branchId: params.branchId,
      branchName: params.branchName,
      carId: params.carId,
      carName: params.carName,
      oldValue: Math.round(params.oldValue),
      newValue: Math.round(params.newValue),
      rolledBack: false,
      rolledBackAt: null,
      externalRestored: false,
      externalRollbackVerified: false,
      externalRollbackNote: null,
      mode: 'live',
      verifiedByReadBack,
    };

    return {
      ok: true,
      operationId,
      checklist,
      validatedUpdateUrl: validatedUrl,
      httpStatus: res.status,
      verifiedByReadBack,
      readBackValue: readBack.stock,
      auditChange,
      error: verifiedByReadBack
        ? null
        : 'تم قبول طلب التعديل (HTTP 2xx) لكن تعذر التحقق الفوري من القيمة عند إعادة القراءة — راجع السجل.',
      timestamp,
    };
  } catch (err: unknown) {
    clearTimeout(timer);
    const msg = sanitizeDiagnosticText(
      err instanceof Error ? err.message : 'فشل الاتصال أثناء التحديث.',
      secrets
    );
    return {
      ok: false,
      operationId,
      checklist,
      validatedUpdateUrl: validatedUrl,
      httpStatus: 0,
      verifiedByReadBack: false,
      readBackValue: null,
      auditChange: null,
      error: msg,
      timestamp,
    };
  }
}

/**
 * Phase 13: Real External Rollback.
 * Restores the previous stock value (`oldValue`) on the external platform API AND verifies via read-back.
 * NEVER reports success if the external API call fails or cannot be executed!
 */
export async function executeExternalStockRollback(
  params: ExternalRollbackParams
): Promise<ExternalRollbackOutcome> {
  const timestamp = new Date().toISOString();
  const fetchImpl = params.fetchImpl ?? fetch;
  const timeoutMs = Math.max(2000, Math.min(15000, params.timeoutMs ?? 9000));
  const change = params.auditChange;
  const service: PlatformId = change.platform ?? 'rentalgate';
  const recordId = change.recordId || change.carId;

  if (!params.writeContractConfirmed || !params.updatePath.trim()) {
    return {
      ok: false,
      externalRestored: false,
      externalVerified: false,
      httpStatus: null,
      readBackValue: null,
      message:
        'فشل Rollback الخارجي: مسار تعديل المخزون في Rental Gate غير موثّق/غير مؤكد، ولن يتم تسجيل Rollback ناجح ما لم تُستعد القيمة في المنصة الخارجية فعلياً.',
      timestamp,
    };
  }

  const formatCheck = validateTokenFormat(params.auth.token, params.auth.scheme);
  if (
    !(params.auth.token || params.auth.cookie) ||
    params.auth.scheme === 'none' ||
    params.auth.scheme === 'unverified' ||
    !formatCheck.valid
  ) {
    return {
      ok: false,
      externalRestored: false,
      externalVerified: false,
      httpStatus: 401,
      readBackValue: null,
      message:
        'فشل Rollback الخارجي: بيانات المصادقة غير مهيأة أو غير مؤكدة على الخادم. لم يتم اعتبار الاستعادة ناجحة.',
      timestamp,
    };
  }

  const built = buildValidatedApiUrl({
    service,
    baseUrl: params.baseUrl,
    method: params.updateMethod,
    endpointPath: params.updatePath,
    pathParams: {
      id: recordId,
      branchId: change.branchId,
      carId: change.carId,
    },
  });

  if (!built.ok) {
    return {
      ok: false,
      externalRestored: false,
      externalVerified: false,
      httpStatus: 400,
      readBackValue: null,
      message: `فشل Rollback الخارجي بسبب رابط غير صالح: ${built.error}`,
      timestamp,
    };
  }

  const payloadRes = buildUpdatePayloadJson(params.payloadTemplate, {
    newStock: change.oldValue,
    quantity: change.oldValue,
    branchId: change.branchId,
    carId: change.carId,
    recordId,
  });

  if (!payloadRes.ok) {
    return {
      ok: false,
      externalRestored: false,
      externalVerified: false,
      httpStatus: 400,
      readBackValue: null,
      message: `فشل Rollback الخارجي: ${payloadRes.error}`,
      timestamp,
    };
  }

  const { headers, secrets } = buildSafeRequestHeaders(service, params.auth);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(built.url, {
      method: params.updateMethod,
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: payloadRes.body,
      signal: controller.signal,
      redirect: 'manual',
    });
    clearTimeout(timer);

    const text = await res.text().catch(() => '');
    if (!res.ok) {
      const diag = classifyHttpStatusError({
        service,
        method: params.updateMethod,
        endpoint: built.url,
        status: res.status,
        contentType: res.headers.get('content-type') || '',
        serverDetail: text.slice(0, 220),
        secrets,
      });
      return {
        ok: false,
        externalRestored: false,
        externalVerified: false,
        httpStatus: res.status,
        readBackValue: null,
        message: `رفضت المنصة الخارجية طلب الاستعادة (Rollback): ${diag.message}`,
        timestamp,
      };
    }

    const readBack = await readBackRecordStock({
      service,
      baseUrl: params.baseUrl,
      readVerifyPath: params.readVerifyPath,
      recordId,
      carId: change.carId,
      branchId: change.branchId,
      headers,
      timeoutMs,
      fetchImpl,
    });

    const verified = readBack.ok && readBack.stock === change.oldValue;
    return {
      ok: true,
      externalRestored: true,
      externalVerified: verified,
      httpStatus: res.status,
      readBackValue: readBack.stock,
      message: verified
        ? `تمت الاستعادة الحقيقية (Rollback) على المنصة الخارجية إلى القيمة ${change.oldValue} وتم التحقق بإعادة القراءة.`
        : `أُرسلت الاستعادة إلى المنصة الخارجية (HTTP ${res.status}) إلى القيمة ${change.oldValue} لكن لم تتأكد إعادة القراءة الفورية.`,
      timestamp,
    };
  } catch (err: unknown) {
    clearTimeout(timer);
    return {
      ok: false,
      externalRestored: false,
      externalVerified: false,
      httpStatus: 0,
      readBackValue: null,
      message: sanitizeDiagnosticText(
        err instanceof Error ? err.message : 'فشل الاتصال بالمنصة الخارجية أثناء Rollback.',
        secrets
      ),
      timestamp,
    };
  }
}

import { NextResponse } from 'next/server';
import {
  authenticateBearerRequest,
  getWorkspaceForUser,
  recordLiveStockAuditChange,
} from '@/lib/serverStore';
import { resolveEffectivePlatformAuth } from '@/lib/authManager';
import {
  DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
  DEFAULT_RG_OBSERVED_UPDATE_METHOD,
  DEFAULT_RG_OBSERVED_UPDATE_PATH,
  executeSafeInventoryUpdate,
} from '@/lib/safeInventoryUpdate';
import { PLATFORM_PROFILES } from '@/core/urlBuilder';
import { checkRateLimit } from '@/lib/rateLimit';

/**
 * Phase 12: Safe Inventory Update Route.
 * Enforces the strict 8-point safety checklist before sending ANY write request
 * (e.g., PATCH /company-car-branches/{id}/edit-stock with {"newStock": N}).
 * Immediately reads back inventory to verify and records Old Value / New Value / Operation ID.
 */
export async function POST(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }

  const rl = checkRateLimit(`update-stock:${auth.user.id}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `تم تجاوز حد التحديثات مؤقتاً. أعد المحاولة بعد ${rl.retryAfterSeconds} ثانية.` },
      { status: 429 }
    );
  }

  let body: {
    branchId?: string;
    branchName?: string;
    carId?: string;
    carName?: string;
    recordId?: string;
    oldValue?: number;
    newValue?: number;
    userApproved?: boolean;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'بيانات الطلب غير صالحة.' }, { status: 400 });
  }

  const ws = await getWorkspaceForUser(auth.user, auth.accessToken);
  const branchId = String(body.branchId || '').trim();
  const carId = String(body.carId || '').trim();

  // Verify branch & car mappings are strictly confirmed on the server
  const branchMapped = ws.branchMappings.some((b) => b.confirmed && b.rgBranchId === branchId);
  const carMapped = ws.carMappings.some((c) => c.confirmed && !c.rejected && c.rgCarId === carId);
  const mappingConfirmed = branchMapped && carMapped;

  const { auth: rgAuth } = resolveEffectivePlatformAuth(auth.user.id, 'rentalgate');

  const outcome = await executeSafeInventoryUpdate({
    service: 'rentalgate',
    baseUrl: ws.settings.rgBaseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl,
    updatePath: ws.settings.rgUpdatePath || DEFAULT_RG_OBSERVED_UPDATE_PATH,
    updateMethod: ws.settings.rgUpdateMethod || DEFAULT_RG_OBSERVED_UPDATE_METHOD,
    payloadTemplate: ws.settings.rgUpdatePayloadTemplate || DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
    readVerifyPath: ws.settings.rgReadPath || PLATFORM_PROFILES.rentalgate.defaultReadPath,
    recordId: String(body.recordId || carId).trim(),
    branchId,
    branchName: String(body.branchName || branchId),
    carId,
    carName: String(body.carName || carId),
    oldValue: Number(body.oldValue),
    newValue: Number(body.newValue),
    mappingConfirmed,
    writeContractConfirmed: ws.settings.rgDocsConfirmed,
    userApproved: Boolean(body.userApproved),
    userId: auth.user.id,
    runId: `live-run-${Date.now()}`,
    auth: rgAuth,
  });

  if (outcome.ok && outcome.auditChange) {
    recordLiveStockAuditChange(auth.user.id, outcome.auditChange);
  }

  const workspace = await getWorkspaceForUser(auth.user, auth.accessToken);
  return NextResponse.json(
    { ...outcome, workspace },
    { status: outcome.ok ? 200 : 400 }
  );
}

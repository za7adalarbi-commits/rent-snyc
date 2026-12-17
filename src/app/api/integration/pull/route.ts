import { NextResponse } from 'next/server';
import {
  applyPlatformPullResult,
  assertNoExternalApiTokens,
  authenticateBearerRequest,
  getWorkspaceForUser,
} from '@/lib/serverStore';
import {
  recordPlatformAuthOutcome,
  resolveEffectivePlatformAuth,
} from '@/lib/authManager';
import { pullPlatformCatalogReadOnly } from '@/lib/platformPullers';
import { PLATFORM_PROFILES } from '@/core/urlBuilder';
import type { PlatformId } from '@/core/types';

/**
 * Phases 2 & 3: Independent Read-Only Paginated Pull Endpoint for Al Maqam OR Rental Gate.
 * - Pulls ALL pages of cars & branches from the selected platform.
 * - Uses strictly server-side credentials via authManager (never accepts tokens from browser).
 * - NEVER deletes existing branches/cars on failure (preserveExistingData: true).
 * - Failure on one platform NEVER impacts the other platform.
 */
export async function POST(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }

  let body: {
    service?: PlatformId;
    branchesPath?: string | null;
    carsPath?: string | null;
    maxPages?: number;
  };

  try {
    body = await req.json();
    assertNoExternalApiTokens(body);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'بيانات الطلب غير صالحة.';
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }

  const service = body.service;
  if (service !== 'maqam' && service !== 'rentalgate') {
    return NextResponse.json(
      { ok: false, error: 'يجب تحديد المنصة المستهدفة: maqam أو rentalgate.' },
      { status: 400 }
    );
  }

  const ws = await getWorkspaceForUser(auth.user, auth.accessToken);
  const { auth: effectiveAuth } = resolveEffectivePlatformAuth(auth.user.id, service);

  const baseUrl =
    service === 'maqam'
      ? ws.settings.maqamBaseUrl || PLATFORM_PROFILES.maqam.defaultBaseUrl
      : ws.settings.rgBaseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl;

  const carsPath =
    (body.carsPath && body.carsPath.trim()) ||
    (service === 'maqam'
      ? ws.settings.maqamEndpointPath || PLATFORM_PROFILES.maqam.defaultReadPath
      : ws.settings.rgReadPath || PLATFORM_PROFILES.rentalgate.defaultReadPath);

  const branchesPath =
    (body.branchesPath && body.branchesPath.trim()) ||
    (service === 'maqam' ? ws.settings.maqamBranchesPath : ws.settings.rgBranchesPath) ||
    null;

  const pullResult = await pullPlatformCatalogReadOnly({
    service,
    baseUrl,
    carsPath,
    branchesPath,
    pageSize: service === 'maqam' ? 50 : 20,
    maxPages: Math.max(1, Math.min(50, body.maxPages ?? 30)),
    timeoutMs: 9000,
    maxRetries: 2,
    auth: effectiveAuth,
  });

  recordPlatformAuthOutcome(auth.user.id, service, {
    ok: pullResult.ok,
    httpStatus: pullResult.httpStatus,
    errorCategory: pullResult.errorCategory,
    errorMessage: pullResult.errorMessage,
  });

  const storeOutcome = applyPlatformPullResult(auth.user.id, pullResult);
  const updatedWorkspace = await getWorkspaceForUser(auth.user, auth.accessToken);

  return NextResponse.json({
    ok: pullResult.ok,
    service,
    preservedExistingData: storeOutcome.preservedExisting,
    httpStatus: pullResult.httpStatus,
    errorCategory: pullResult.errorCategory,
    errorMessage: pullResult.errorMessage,
    validatedUrl: pullResult.validatedUrl,
    pagesFetched: pullResult.pagesFetched,
    totalPagesReported: pullResult.totalPagesReported,
    branchesPulled: pullResult.branches.length,
    carsPulled: pullResult.cars.length,
    branchesSource: pullResult.branchesSource,
    latencyMs: pullResult.latencyMs,
    checkedAt: pullResult.checkedAt,
    workspace: updatedWorkspace,
  });
}

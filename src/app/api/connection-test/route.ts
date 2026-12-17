import { NextResponse } from 'next/server';
import {
  assertNoExternalApiTokens,
  authenticateBearerRequest,
  recordApiHealthSnapshot,
} from '@/lib/serverStore';
import {
  recordPlatformAuthOutcome,
  resolveEffectivePlatformAuth,
} from '@/lib/authManager';
import { runSafeSourceDiagnostic } from '@/core/diagnosticProbe';

/**
 * Independent Per-Platform Safe Read-Only Diagnostic Endpoint.
 *
 * Security & Safety Guarantees:
 * - Strictly Read-Only (GET only; rejects PATCH, PUT, POST, DELETE)
 * - Rejects any Tokens or Cookies sent from browser request bodies
 * - Checks SERVER-ONLY credentials from authManager (process.env or secure runtime memory) without ever exposing secrets to client or logs
 * - Never assumes Bearer Token unless explicitly confirmed
 * - Never modifies any inventory data (inventoryModified: false)
 */
export async function POST(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }

  let body: {
    service?: 'maqam' | 'rentalgate';
    baseUrl?: string;
    endpointPath?: string;
    path?: string;
    method?: string;
    queryParams?: Record<string, string | number | null | undefined>;
  };

  try {
    body = await req.json();
    assertNoExternalApiTokens(body);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'طلب غير صالح.';
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }

  const service = body.service;
  if (service !== 'maqam' && service !== 'rentalgate') {
    return NextResponse.json(
      { ok: false, error: 'يجب تحديد المنصة بشكل مستقل: maqam أو rentalgate.' },
      { status: 400 }
    );
  }

  const requestedMethod = String(body.method || 'GET').trim().toUpperCase();
  const pathInput = body.path !== undefined ? body.path : body.endpointPath;

  const defaultQuery: Record<string, string | number> =
    service === 'maqam' ? { page: 0, size: 50 } : { page: 0, size: 20 };

  const queryParams =
    body.queryParams && Object.keys(body.queryParams).length > 0
      ? body.queryParams
      : defaultQuery;

  const { auth: serverAuth } = resolveEffectivePlatformAuth(auth.user.id, service);
  const startedAt = Date.now();

  const report = await runSafeSourceDiagnostic({
    service,
    baseUrl: body.baseUrl || '',
    method: requestedMethod,
    path: pathInput || '',
    queryParams,
    serverAuth,
    timeoutMs: 9000,
    maxRetries: 2,
    maxDiagnosticPages: 25,
  });

  const latencyMs = Date.now() - startedAt;

  recordPlatformAuthOutcome(auth.user.id, service, {
    ok: report.ok,
    httpStatus: report.httpStatus,
    errorCategory: report.errorCategory,
    errorMessage: report.responseError,
  });

  recordApiHealthSnapshot(
    auth.user.id,
    {
      id: `hlth-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      service,
      method: requestedMethod,
      endpointUrl: report.validatedUrl || body.baseUrl || '/',
      httpStatus: report.httpStatus || null,
      category: report.errorCategory,
      ok: report.ok,
      latencyMs,
      pagesFetched: report.paginationStatus.pagesRead,
      itemsFetched: report.paginationStatus.recordsFetched,
      checkedAt: report.checkedAt,
      summary: report.ok
        ? `نجح الفحص: قراءة ${report.paginationStatus.recordsFetched} سجل عبر ${report.paginationStatus.pagesRead} صفحة`
        : report.responseError || `HTTP ${report.httpStatus}`,
    },
    report.ok
      ? null
      : {
          id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: report.checkedAt,
          service,
          method: requestedMethod,
          endpoint: report.validatedUrl || String(pathInput || '/'),
          httpStatus: report.httpStatus || null,
          category: report.errorCategory,
          message: report.responseError || `HTTP ${report.httpStatus}`,
          resolutionHint: report.authenticationDetail,
        }
  );

  return NextResponse.json({
    ...report,
    stage: !report.urlValid
      ? 'url_validation'
      : !report.hostReachable
        ? 'network'
        : 'https_probe',
    endpoint: report.path || '/',
    status: report.httpStatus,
    error: report.responseError,
    message: report.ok
      ? `[${report.serviceLabel} · GET ${report.path}] نجح الاتصال الفعلي وقراءة ${report.paginationStatus.recordsFetched} سجل عبر ${report.paginationStatus.pagesRead} صفحة بدون تعديل أي مخزون.`
      : undefined,
  });
}

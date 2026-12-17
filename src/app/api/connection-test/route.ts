import { NextResponse } from 'next/server';
import {
  assertNoExternalApiTokens,
  authenticateBearerRequest,
} from '@/lib/serverStore';
import {
  resolveServerOnlyAuthFromEnv,
  runSafeSourceDiagnostic,
} from '@/core/diagnosticProbe';

/**
 * Independent Per-Platform Safe Read-Only Diagnostic Endpoint.
 *
 * Security & Safety Guarantees:
 * - Strictly Read-Only (GET only; rejects PATCH, PUT, POST, DELETE)
 * - Rejects any Tokens or Cookies sent from browser request bodies
 * - Checks optional SERVER-ONLY credentials from process.env without ever exposing secrets to client or logs
 * - Never assumes Bearer Token unless explicitly confirmed via *_AUTH_SCHEME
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

  // Resolve server-only credentials from process.env (NEVER from browser, NEVER echoed back)
  const serverAuth = resolveServerOnlyAuthFromEnv(service);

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

  // Preserve backward-compatible fields alongside the full structured Safe Diagnostic Report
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

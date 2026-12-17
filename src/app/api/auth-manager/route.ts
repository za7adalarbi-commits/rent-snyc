import { NextResponse } from 'next/server';
import {
  authenticateBearerRequest,
  getWorkspaceForUser,
  recordApiHealthSnapshot,
} from '@/lib/serverStore';
import {
  getAllPlatformAuthStatuses,
  persistEncryptedCredentialsToSupabase,
  recordPlatformAuthOutcome,
  resolveEffectivePlatformAuth,
  setRuntimePlatformCredentials,
  validateTokenFormat,
} from '@/lib/authManager';
import { runSafeSourceDiagnostic } from '@/core/diagnosticProbe';
import { PLATFORM_PROFILES } from '@/core/urlBuilder';
import { checkRateLimit } from '@/lib/rateLimit';
import type { PlatformId } from '@/core/types';

/**
 * Phase 6: Independent Server-Only Authentication Manager Endpoint.
 * - GET returns ONLY masked/redacted status metadata (zero tokens or cookies).
 * - POST updates runtime server-memory credentials for maqam OR rentalgate independently
 *   and optionally runs a live Read-Only GET auth check.
 * - Raw credentials are NEVER echoed in responses, NEVER logged, and NEVER written to disk.
 */
export async function GET(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }

  const ws = await getWorkspaceForUser(auth.user, auth.accessToken);
  const statuses = getAllPlatformAuthStatuses(auth.user.id, {
    maqam: ws.settings.maqamBaseUrl,
    rentalgate: ws.settings.rgBaseUrl,
  });

  return NextResponse.json({
    ok: true,
    platforms: statuses,
    note: 'تُحفظ بيانات المصادقة على الخادم فقط (متغيرات بيئة Vercel أو ذاكرة الخادم الآمنة) ولا تُرسل أبداً إلى المتصفح.',
  });
}

export async function POST(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }

  let body: {
    service?: PlatformId;
    authScheme?: string;
    token?: string | null;
    cookie?: string | null;
    customHeaderName?: string | null;
    clearSecrets?: boolean;
    runTest?: boolean;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'بيانات الطلب غير صالحة.' }, { status: 400 });
  }

  const service = body.service;
  if (service !== 'maqam' && service !== 'rentalgate') {
    return NextResponse.json(
      { ok: false, error: 'يجب تحديد المنصة بشكل مستقل: maqam أو rentalgate.' },
      { status: 400 }
    );
  }

  const rl = checkRateLimit(`auth-mgr:${auth.user.id}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `تم تجاوز حد المحاولات مؤقتاً. انتظر ${rl.retryAfterSeconds} ثانية.` },
      { status: 429 }
    );
  }

  try {
    let status = getAllPlatformAuthStatuses(auth.user.id)[service];

    // Apply encrypted credential update (AES-256-GCM) in memory AND Supabase when configured
    if (
      body.clearSecrets ||
      body.authScheme !== undefined ||
      body.token !== undefined ||
      body.cookie !== undefined ||
      body.customHeaderName !== undefined
    ) {
      status = setRuntimePlatformCredentials(auth.user.id, service, {
        authScheme: body.authScheme ?? status.authScheme,
        token: body.token,
        cookie: body.cookie,
        customHeaderName: body.customHeaderName,
        clearSecrets: Boolean(body.clearSecrets),
      });
      await persistEncryptedCredentialsToSupabase(
        auth.user.id,
        auth.accessToken,
        service,
        Boolean(body.clearSecrets)
      );
    }

    let testReport = null;
    if (body.runTest) {
      const ws = await getWorkspaceForUser(auth.user, auth.accessToken);
      const { auth: effectiveAuth } = resolveEffectivePlatformAuth(auth.user.id, service);
      const formatCheck = validateTokenFormat(effectiveAuth.token, effectiveAuth.scheme);

      const baseUrl =
        service === 'maqam' ? ws.settings.maqamBaseUrl : ws.settings.rgBaseUrl;
      const readPath =
        service === 'maqam' ? ws.settings.maqamEndpointPath : ws.settings.rgReadPath;
      const queryParams =
        service === 'maqam' ? { page: 0, size: 50 } : { page: 0, size: 20 };

      if (!formatCheck.valid) {
        recordPlatformAuthOutcome(auth.user.id, service, {
          ok: false,
          httpStatus: 401,
          errorCategory: 'auth_error',
          errorMessage: formatCheck.warning,
        });
        status = getAllPlatformAuthStatuses(auth.user.id, {
          maqam: ws.settings.maqamBaseUrl,
          rentalgate: ws.settings.rgBaseUrl,
        })[service];
        return NextResponse.json({
          ok: false,
          status,
          error: formatCheck.warning,
        });
      }

      const started = Date.now();
      testReport = await runSafeSourceDiagnostic({
        service,
        baseUrl: baseUrl || PLATFORM_PROFILES[service].defaultBaseUrl,
        method: 'GET',
        path: readPath || PLATFORM_PROFILES[service].defaultReadPath,
        queryParams,
        serverAuth: effectiveAuth,
        timeoutMs: 9000,
        maxRetries: 1,
        maxDiagnosticPages: 2,
      });
      const latencyMs = Date.now() - started;

      recordPlatformAuthOutcome(auth.user.id, service, {
        ok: testReport.ok,
        httpStatus: testReport.httpStatus,
        errorCategory: testReport.errorCategory,
        errorMessage: testReport.responseError,
      });

      recordApiHealthSnapshot(
        auth.user.id,
        {
          id: `hlth-${Date.now()}`,
          service,
          method: 'GET',
          endpointUrl: testReport.validatedUrl || baseUrl,
          httpStatus: testReport.httpStatus || null,
          category: testReport.errorCategory,
          ok: testReport.ok,
          latencyMs,
          pagesFetched: testReport.paginationStatus.pagesRead,
          itemsFetched: testReport.paginationStatus.recordsFetched,
          checkedAt: testReport.checkedAt,
          summary: testReport.ok
            ? `اختبار مصادقة ناجح: قراءة ${testReport.paginationStatus.recordsFetched} سجل`
            : testReport.responseError || `رفض HTTP ${testReport.httpStatus}`,
        },
        testReport.ok
          ? null
          : {
              id: `err-${Date.now()}`,
              timestamp: testReport.checkedAt,
              service,
              method: 'GET',
              endpoint: testReport.validatedUrl || readPath,
              httpStatus: testReport.httpStatus || null,
              category: testReport.errorCategory,
              message: testReport.responseError || `HTTP ${testReport.httpStatus}`,
              resolutionHint: testReport.authenticationDetail,
            }
      );

      status = getAllPlatformAuthStatuses(auth.user.id, {
        maqam: ws.settings.maqamBaseUrl,
        rentalgate: ws.settings.rgBaseUrl,
      })[service];
    }

    return NextResponse.json({
      ok: true,
      status,
      testReport,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'تعذر تحديث إعدادات المصادقة.';
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
}

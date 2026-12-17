import { NextResponse } from 'next/server';
import { authenticateBearerRequest, getWorkspaceForUser } from '@/lib/serverStore';
import { resolveEffectivePlatformAuth } from '@/lib/authManager';
import {
  PLATFORM_PROFILES,
  buildValidatedApiUrl,
  parseEndpointInput,
} from '@/core/urlBuilder';
import { runSafeSourceDiagnostic } from '@/core/diagnosticProbe';
import { checkRateLimit } from '@/lib/rateLimit';
import type { PlatformId } from '@/core/types';

/**
 * Phase 4 & 16: Strictly Read-Only API Explorer.
 * - Accepts full HTTPS URL or relative path, parses Base URL / Path / Method / Query / Pagination automatically.
 * - Strictly blocks non-GET write methods to guarantee zero external inventory mutation.
 * - Uses server-stored encrypted credentials ONLY (zero tokens returned to browser).
 */
export async function POST(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }

  const rl = checkRateLimit(`explorer:${auth.user.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `تم تجاوز حد طلبات API Explorer مؤقتاً. أعد المحاولة بعد ${rl.retryAfterSeconds} ثانية.` },
      { status: 429 }
    );
  }

  let body: {
    service?: PlatformId;
    rawInput?: string;
    baseUrl?: string;
    executeLive?: boolean;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'بيانات الطلب غير صالحة.' }, { status: 400 });
  }

  const service = body.service;
  if (service !== 'maqam' && service !== 'rentalgate') {
    return NextResponse.json({ ok: false, error: 'حدد المنصة: maqam أو rentalgate.' }, { status: 400 });
  }

  const ws = await getWorkspaceForUser(auth.user, auth.accessToken);
  const fallbackBase =
    body.baseUrl ||
    (service === 'maqam' ? ws.settings.maqamBaseUrl : ws.settings.rgBaseUrl) ||
    PLATFORM_PROFILES[service].defaultBaseUrl;

  const parsed = parseEndpointInput(body.rawInput || '', service, fallbackBase);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, parsed, error: parsed.error }, { status: 400 });
  }

  if (parsed.method !== 'GET') {
    return NextResponse.json(
      {
        ok: false,
        parsed,
        error: `ممنوع تنفيذ عمليات كتابة (${parsed.method}) داخل API Explorer أو اختبارات الاتصال. يُسمح بـ GET فقط.`,
      },
      { status: 400 }
    );
  }

  const built = buildValidatedApiUrl({
    service,
    baseUrl: parsed.baseUrl,
    method: 'GET',
    endpointPath: parsed.path,
    queryParams: parsed.queryParams,
  });

  if (!built.ok) {
    return NextResponse.json({ ok: false, parsed, error: built.error }, { status: 400 });
  }

  if (!body.executeLive) {
    return NextResponse.json({
      ok: true,
      parsed,
      validatedUrl: built.url,
      warnings: [...parsed.warnings, ...built.warnings],
      probeReport: null,
    });
  }

  const { auth: serverAuth } = resolveEffectivePlatformAuth(auth.user.id, service);
  const probeReport = await runSafeSourceDiagnostic({
    service,
    baseUrl: parsed.baseUrl,
    method: 'GET',
    path: parsed.path,
    queryParams: parsed.queryParams,
    serverAuth,
    timeoutMs: 9000,
    maxRetries: 1,
    maxDiagnosticPages: 2,
  });

  return NextResponse.json({
    ok: probeReport.ok,
    parsed,
    validatedUrl: built.url,
    warnings: [...parsed.warnings, ...built.warnings],
    probeReport,
  });
}

import { NextResponse } from 'next/server';
import {
  assertNoExternalApiTokens,
  authenticateBearerRequest,
} from '@/lib/serverStore';
import {
  buildValidatedApiUrl,
  classifyHttpStatusError,
  sanitizeDiagnosticText,
} from '@/core/urlBuilder';

/**
 * Independent Per-Platform URL Validation & Non-Credentialed HTTPS Reachability Test.
 * Strictly rejects any Tokens or Cookies (tokens stay strictly inside Chrome Extension).
 * Never alters any inventory data.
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
    method?: string;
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

  const method = (body.method || 'GET').toUpperCase();
  const built = buildValidatedApiUrl({
    service,
    baseUrl: body.baseUrl,
    endpointPath: body.endpointPath,
    queryParams: service === 'maqam' ? { page: 0, size: 50 } : undefined,
  });

  if (!built.ok) {
    return NextResponse.json(
      {
        ok: false,
        stage: 'url_validation',
        service,
        method,
        endpoint: built.endpoint || '/',
        status: 400,
        code: built.code,
        inventoryModified: false,
        error: `[${service === 'maqam' ? 'نظام المقام' : 'Rental Gate'} · ${method} ${built.endpoint || '/'}] ${built.error}`,
      },
      { status: 200 }
    );
  }

  // Perform a safe, read-only, token-free HTTPS probe to verify DNS/TLS and detect 400/404/429/500 path errors
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(built.url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      redirect: 'manual',
    });
    clearTimeout(timer);

    const parsed = new URL(built.url);
    const endpointOnly = parsed.pathname;

    if (res.status >= 200 && res.status < 300) {
      return NextResponse.json({
        ok: true,
        stage: 'https_probe',
        service,
        method: 'GET',
        endpoint: endpointOnly,
        validatedUrl: built.url,
        warnings: built.warnings,
        status: res.status,
        inventoryModified: false,
        message: `[${service === 'maqam' ? 'نظام المقام' : 'Rental Gate'} · GET ${endpointOnly}] الرابط والمسار صحيحان والخادم استجاب بنجاح (HTTP ${res.status}).`,
      });
    }

    // 401 or 403 on a token-free probe means the HTTPS host & path exist and properly enforce authentication
    if (res.status === 401 || res.status === 403) {
      const diag = classifyHttpStatusError({
        service,
        method: 'GET',
        endpoint: endpointOnly,
        status: res.status,
      });
      return NextResponse.json({
        ok: true,
        requiresChromeToken: true,
        stage: 'https_probe',
        service,
        method: 'GET',
        endpoint: endpointOnly,
        validatedUrl: built.url,
        warnings: built.warnings,
        status: res.status,
        inventoryModified: false,
        message: `[${service === 'maqam' ? 'نظام المقام' : 'Rental Gate'} · GET ${endpointOnly}] تم التحقق من صحة الرابط والمسار (الخادم نشط وطلب المصادقة HTTP ${res.status} كما هو متوقع لأن التوكن محفوظ محلياً في إضافة Chrome فقط).`,
        diagnostic: diag.message,
      });
    }

    // 400, 404, 429, 500+ indicate an actual path/server/rate-limit issue
    const diag = classifyHttpStatusError({
      service,
      method: 'GET',
      endpoint: endpointOnly,
      status: res.status,
    });
    return NextResponse.json({
      ok: false,
      stage: 'https_probe',
      service,
      method: 'GET',
      endpoint: endpointOnly,
      validatedUrl: built.url,
      warnings: built.warnings,
      status: res.status,
      inventoryModified: false,
      error: diag.message,
    });
  } catch (err: unknown) {
    clearTimeout(timer);
    const parsed = new URL(built.url);
    const safeMsg = sanitizeDiagnosticText(
      err instanceof Error ? err.message : 'تعذر الوصول إلى الخادم حالياً'
    );
    return NextResponse.json({
      ok: false,
      stage: 'network',
      service,
      method: 'GET',
      endpoint: parsed.pathname,
      validatedUrl: built.url,
      warnings: built.warnings,
      status: 0,
      inventoryModified: false,
      error: `[${service === 'maqam' ? 'نظام المقام' : 'Rental Gate'} · GET ${parsed.pathname}] تعذر الوصول إلى الخادم عبر الشبكة (${safeMsg}) — تم التحقق من سلامة صيغة الرابط ولم يتم تعديل أي مخزون.`,
    });
  }
}

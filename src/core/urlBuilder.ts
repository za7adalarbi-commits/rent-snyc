/**
 * Strict URL Builder, Path Deduplicator, Per-Platform Validator & Safe HTTP Error Classifier
 * Prevents "Invalid path specified in request URL" across Al Maqam and Rental Gate integrations.
 */

export type PlatformServiceId = 'maqam' | 'rentalgate' | 'vercel';

export interface PlatformApiProfile {
  id: PlatformServiceId;
  labelAr: string;
  adminPortalUrl: string;
  defaultBaseUrl: string;
  allowedHosts: ReadonlySet<string>;
}

export const PLATFORM_PROFILES: Record<'maqam' | 'rentalgate', PlatformApiProfile> = {
  maqam: {
    id: 'maqam',
    labelAr: 'نظام المقام (Al Maqam)',
    adminPortalUrl: 'https://admin.almaqamrc.com.sa/cars',
    defaultBaseUrl: 'https://elmakam.net/api/',
    allowedHosts: new Set(['elmakam.net', 'admin.almaqamrc.com.sa']),
  },
  rentalgate: {
    id: 'rentalgate',
    labelAr: 'نظام Rental Gate',
    adminPortalUrl: 'https://vendor.rentalgate.net/',
    defaultBaseUrl: 'https://api.rentalgate.net/api/',
    allowedHosts: new Set([
      'api.rentalgate.net',
      'vendor.rentalgate.net',
      'admin.rentalgate.net',
    ]),
  },
};

export interface BuildApiUrlInput {
  service: 'maqam' | 'rentalgate';
  baseUrl: string | null | undefined;
  endpointPath: string | null | undefined;
  pathParams?: Record<string, string | number | null | undefined>;
  queryParams?: Record<string, string | number | null | undefined>;
}

export interface BuildApiUrlSuccess {
  ok: true;
  service: 'maqam' | 'rentalgate';
  url: string;
  origin: string;
  endpointPath: string;
  normalizedBaseUrl: string;
  warnings: string[];
}

export interface BuildApiUrlFailure {
  ok: false;
  service: 'maqam' | 'rentalgate';
  code:
    | 'MISSING_BASE_URL'
    | 'INVALID_BASE_URL'
    | 'INSECURE_PROTOCOL'
    | 'HOST_NOT_ALLOWED'
    | 'MISSING_ENDPOINT'
    | 'INVALID_PATH_PARAM'
    | 'UNRESOLVED_PLACEHOLDER'
    | 'INVALID_PATH';
  endpoint: string;
  error: string;
}

export type BuildApiUrlResult = BuildApiUrlSuccess | BuildApiUrlFailure;

function isEmptyOrNullishLiteral(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  const trimmed = String(value).trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return lower === 'undefined' || lower === 'null' || lower === 'nan';
}

/**
 * Redacts Tokens, Cookies, Authorization headers, and sensitive query parameters from any diagnostic string.
 */
export function sanitizeDiagnosticText(message: string, secrets: Array<string | null | undefined> = []): string {
  let safe = String(message || '');
  for (const s of secrets) {
    const trimmed = String(s || '').trim();
    if (trimmed.length >= 6) {
      safe = safe.split(trimmed).join('[REDACTED]');
    }
  }
  safe = safe.replace(/(Bearer|Token)\s+[A-Za-z0-9._\-+/=]{8,}/gi, '$1 [REDACTED]');
  safe = safe.replace(/(Cookie|Set-Cookie|X-API-Key|Authorization)\s*[:=]\s*[^\r\n;]+/gi, '$1: [REDACTED]');
  safe = safe.replace(/([?&](?:token|access_token|api_key|apikey|cookie|session)=)[^&\s]+/gi, '$1[REDACTED]');
  return safe;
}

/**
 * Strips leading/trailing slashes and removes overlapping base-path prefixes to prevent `/api/api/...`.
 */
function mergePathSegments(basePathname: string, rawEndpointPathname: string): {
  mergedPathname: string;
  deduplicated: boolean;
} {
  const baseSegments = basePathname.split('/').filter(Boolean);
  const endpointSegments = rawEndpointPathname.split('/').filter(Boolean);

  // Detect longest overlap where suffix of baseSegments equals prefix of endpointSegments
  // e.g. base=/api + endpoint=/api/cars/... => overlap=1 ('api') => /api/cars/...
  let overlap = 0;
  const maxCheck = Math.min(baseSegments.length, endpointSegments.length);
  for (let len = maxCheck; len >= 1; len--) {
    let matches = true;
    for (let i = 0; i < len; i++) {
      if (baseSegments[baseSegments.length - len + i].toLowerCase() !== endpointSegments[i].toLowerCase()) {
        matches = false;
        break;
      }
    }
    if (matches) {
      overlap = len;
      break;
    }
  }

  const combined = [...baseSegments, ...endpointSegments.slice(overlap)];
  return {
    mergedPathname: '/' + combined.join('/'),
    deduplicated: overlap > 0,
  };
}

/**
 * Builds and strictly validates a request URL using the standard WHATWG URL constructor.
 * Prevents:
 * - "Invalid path specified in request URL"
 * - undefined/null/empty base URLs or endpoints
 * - Duplicate prefixes like /api/api/...
 * - Double query strings like ?page=0&size=50?page=0&size=50
 * - Unresolved {{placeholders}} or traversal (..)
 * - Mixing Al Maqam and Rental Gate hosts
 */
export function buildValidatedApiUrl(input: BuildApiUrlInput): BuildApiUrlResult {
  const profile = PLATFORM_PROFILES[input.service];
  const warnings: string[] = [];

  if (isEmptyOrNullishLiteral(input.baseUrl)) {
    return {
      ok: false,
      service: input.service,
      code: 'MISSING_BASE_URL',
      endpoint: String(input.endpointPath || ''),
      error: `رابط Base URL الخاص بـ ${profile.labelAr} فارغ أو غير محدد (undefined/null).`,
    };
  }

  let parsedBase: URL;
  try {
    parsedBase = new URL(String(input.baseUrl).trim());
  } catch {
    return {
      ok: false,
      service: input.service,
      code: 'INVALID_BASE_URL',
      endpoint: String(input.endpointPath || ''),
      error: `صيغة Base URL غير صالحة لـ ${profile.labelAr}: تأكد من بدء الرابط بـ https://.`,
    };
  }

  if (parsedBase.protocol !== 'https:') {
    return {
      ok: false,
      service: input.service,
      code: 'INSECURE_PROTOCOL',
      endpoint: String(input.endpointPath || ''),
      error: `مرفوض أمنياً لـ ${profile.labelAr}: يجب استخدام بروتوكول HTTPS فقط.`,
    };
  }

  if (!profile.allowedHosts.has(parsedBase.hostname.toLowerCase())) {
    return {
      ok: false,
      service: input.service,
      code: 'HOST_NOT_ALLOWED',
      endpoint: String(input.endpointPath || ''),
      error: `النطاق (${parsedBase.hostname}) غير مصرح به لـ ${profile.labelAr}. النطاقات المسموحة: ${Array.from(profile.allowedHosts).join('، ')}.`,
    };
  }

  if (isEmptyOrNullishLiteral(input.endpointPath)) {
    return {
      ok: false,
      service: input.service,
      code: 'MISSING_ENDPOINT',
      endpoint: '',
      error: `مسار الطلب (Endpoint) لـ ${profile.labelAr} فارغ أو غير محدد (undefined/null). يرجى إدخال المسار الفعلي من التوثيق أو طلبات Network.`,
    };
  }

  let rawEndpoint = String(input.endpointPath).trim();

  // Substitute template pathParams safely, rejecting null/undefined/empty values
  if (input.pathParams) {
    for (const [paramKey, paramVal] of Object.entries(input.pathParams)) {
      const placeholderRegex = new RegExp(`\\{\\{\\s*${paramKey}\\s*\\}\\}`, 'g');
      if (placeholderRegex.test(rawEndpoint)) {
        if (isEmptyOrNullishLiteral(paramVal)) {
          return {
            ok: false,
            service: input.service,
            code: 'INVALID_PATH_PARAM',
            endpoint: rawEndpoint,
            error: `قيمة المعامل (${paramKey}) في مسار ${profile.labelAr} فارغة أو undefined.`,
          };
        }
        rawEndpoint = rawEndpoint.replace(placeholderRegex, encodeURIComponent(String(paramVal).trim()));
      }
    }
  }

  // Reject any leftover unresolved {{placeholders}}
  if (/\{\{[^}]+\}\}/.test(rawEndpoint)) {
    return {
      ok: false,
      service: input.service,
      code: 'UNRESOLVED_PLACEHOLDER',
      endpoint: rawEndpoint,
      error: `يحتوي مسار ${profile.labelAr} على متغير غير معبأ (${rawEndpoint.match(/\{\{[^}]+\}\}/)?.[0]}).`,
    };
  }

  // Handle accidental full URL pasted into endpointPath
  let endpointPathname = rawEndpoint;
  const embeddedQueryParams = new URLSearchParams();

  if (/^https?:\/\//i.test(rawEndpoint)) {
    let pastedUrl: URL;
    try {
      pastedUrl = new URL(rawEndpoint);
    } catch {
      return {
        ok: false,
        service: input.service,
        code: 'INVALID_PATH',
        endpoint: rawEndpoint,
        error: `المسار المدخل لـ ${profile.labelAr} يحتوي على رابط غير صالح.`,
      };
    }
    if (pastedUrl.origin.toLowerCase() !== parsedBase.origin.toLowerCase()) {
      return {
        ok: false,
        service: input.service,
        code: 'HOST_NOT_ALLOWED',
        endpoint: pastedUrl.pathname,
        error: `المسار المدخل ينتمي إلى نطاق مختلف (${pastedUrl.hostname}) عن Base URL (${parsedBase.hostname}). افصل إعدادات المقام عن Rental Gate.`,
      };
    }
    endpointPathname = pastedUrl.pathname;
    pastedUrl.searchParams.forEach((v, k) => embeddedQueryParams.set(k, v));
    warnings.push('تم استخلاص المسار تلقائياً من الرابط الكامل لمنع تكرار النطاق في URL.');
  } else {
    // Reject scheme-relative or whitespace/control chars in path
    if (/^\/\//.test(rawEndpoint) || /[\s\r\n\t]/.test(rawEndpoint)) {
      return {
        ok: false,
        service: input.service,
        code: 'INVALID_PATH',
        endpoint: rawEndpoint,
        error: `المسار يحتوي على مسافات أو بادئة غير صالحة (${rawEndpoint}).`,
      };
    }
    const qIndex = rawEndpoint.indexOf('?');
    if (qIndex >= 0) {
      endpointPathname = rawEndpoint.slice(0, qIndex);
      const rawQuery = rawEndpoint.slice(qIndex + 1);
      new URLSearchParams(rawQuery).forEach((v, k) => embeddedQueryParams.set(k, v));
    }
  }

  // Reject path traversal or literal undefined/null segments
  const rawSegments = endpointPathname.split('/').filter(Boolean);
  if (rawSegments.length === 0) {
    return {
      ok: false,
      service: input.service,
      code: 'MISSING_ENDPOINT',
      endpoint: endpointPathname,
      error: `مسار الطلب (Endpoint) لـ ${profile.labelAr} فارغ بعد التنظيف.`,
    };
  }
  for (const seg of rawSegments) {
    const lowerSeg = seg.toLowerCase();
    if (seg === '..' || seg === '.' || lowerSeg === 'undefined' || lowerSeg === 'null') {
      return {
        ok: false,
        service: input.service,
        code: 'INVALID_PATH',
        endpoint: endpointPathname,
        error: `المسار يحتوي على جزء غير صالح (${seg}) مما يسبب خطأ Invalid path specified in request URL.`,
      };
    }
  }

  // Merge baseUrl pathname and endpoint pathname while deduplicating overlapping prefixes like /api + /api/...
  const { mergedPathname, deduplicated } = mergePathSegments(parsedBase.pathname, endpointPathname);
  if (deduplicated) {
    warnings.push('تم منع تكرار بادئة المسار (مثل /api/api) تلقائياً.');
  }

  // Construct final URL strictly via WHATWG URL constructor
  let finalUrl: URL;
  try {
    finalUrl = new URL(mergedPathname, parsedBase.origin);
  } catch {
    return {
      ok: false,
      service: input.service,
      code: 'INVALID_PATH',
      endpoint: mergedPathname,
      error: `تعذر تكوين رابط صالح باستخدام URL constructor لمسار ${profile.labelAr}.`,
    };
  }

  // Carry base query params -> embedded endpoint query params -> explicit queryParams (cleanly deduplicated)
  parsedBase.searchParams.forEach((v, k) => finalUrl.searchParams.set(k, v));
  embeddedQueryParams.forEach((v, k) => finalUrl.searchParams.set(k, v));
  if (input.queryParams) {
    for (const [k, v] of Object.entries(input.queryParams)) {
      if (isEmptyOrNullishLiteral(v)) {
        return {
          ok: false,
          service: input.service,
          code: 'INVALID_PATH_PARAM',
          endpoint: mergedPathname,
          error: `قيمة معامل الاستعلام (${k}) غير صالحة (undefined/null).`,
        };
      }
      finalUrl.searchParams.set(k, String(v).trim());
    }
  }

  // Final strict sanity check on constructed URL
  if (
    finalUrl.protocol !== 'https:' ||
    !profile.allowedHosts.has(finalUrl.hostname.toLowerCase()) ||
    finalUrl.pathname.includes('//')
  ) {
    return {
      ok: false,
      service: input.service,
      code: 'INVALID_PATH',
      endpoint: finalUrl.pathname,
      error: `الرابط النهائي لم يجتز التحقق الأمني وصحة المسار لـ ${profile.labelAr}.`,
    };
  }

  const normalizedBase = new URL(
    parsedBase.pathname.endsWith('/') ? parsedBase.pathname : `${parsedBase.pathname}/`,
    parsedBase.origin
  ).toString();

  return {
    ok: true,
    service: input.service,
    url: finalUrl.toString(),
    origin: finalUrl.origin,
    endpointPath: `${finalUrl.pathname}${finalUrl.search}`,
    normalizedBaseUrl: normalizedBase,
    warnings,
  };
}

export interface HttpErrorDiagnostic {
  service: PlatformServiceId;
  method: string;
  endpoint: string;
  status: number;
  authExpired: boolean;
  retryable: boolean;
  message: string;
}

/**
 * Classifies HTTP 400, 401, 403, 404, 429, 500+ into clear Arabic diagnostics
 * logging ONLY service, method, endpoint pathname, and status (NEVER tokens or cookies).
 */
export function classifyHttpStatusError(params: {
  service: PlatformServiceId;
  method: string;
  endpoint: string;
  status: number;
  serverDetail?: string | null;
  secrets?: Array<string | null | undefined>;
}): HttpErrorDiagnostic {
  const { service, status } = params;
  const method = (params.method || 'GET').toUpperCase();
  const safeEndpoint = sanitizeDiagnosticText(params.endpoint || '/', params.secrets);
  const serviceLabel =
    service === 'maqam'
      ? 'نظام المقام'
      : service === 'rentalgate'
        ? 'Rental Gate'
        : 'لوحة Vercel';

  const safeDetail = params.serverDetail
    ? sanitizeDiagnosticText(String(params.serverDetail).slice(0, 180), params.secrets)
    : '';

  let explanation: string;
  let authExpired = false;
  let retryable = false;

  switch (status) {
    case 400:
      explanation =
        'طلب غير صالح (HTTP 400): المسار (Endpoint) أو معاملات الطلب غير مقبولة من الخادم. تحقق من صيغة الرابط والمسار وعدم وجود قيم فارغة أو تكرار في المسار.';
      break;
    case 401:
      authExpired = true;
      explanation =
        'فشل المصادقة (HTTP 401): توكن API منتهي الصلاحية أو غير صحيح. حدّث التوكن محلياً داخل إضافة Chrome.';
      break;
    case 403:
      authExpired = true;
      explanation =
        'ممنوع الوصول (HTTP 403): الحساب أو التوكن لا يملك صلاحية الوصول إلى هذا المسار.';
      break;
    case 404:
      explanation =
        'المسار غير موجود (HTTP 404): عنوان الـ Endpoint غير صحيح أو غير موثق على هذا الخادم. راجع طلبات Network الفعلية أو توثيق API الرسمي.';
      break;
    case 429:
      retryable = true;
      explanation =
        'تجاوز حد الطلبات (HTTP 429): تم إرسال طلبات كثيرة مؤقتاً. ستتوقف المزامنة الحالية بأمان وتعيد المحاولة لاحقاً دون تعديل المخزون.';
      break;
    default:
      if (status >= 500) {
        retryable = true;
        explanation = `خطأ داخلي في خادم المنصة (HTTP ${status}): الخدمة غير متاحة مؤقتاً ولم يتم تعديل أي بيانات مخزون.`;
      } else {
        explanation = `استجابة غير متوقعة من الخادم (HTTP ${status}).`;
      }
  }

  const metaPrefix = `[${serviceLabel} · ${method} ${safeEndpoint}]`;
  const message = safeDetail
    ? `${metaPrefix} ${explanation} (${safeDetail})`
    : `${metaPrefix} ${explanation}`;

  return {
    service,
    method,
    endpoint: safeEndpoint,
    status,
    authExpired,
    retryable,
    message,
  };
}

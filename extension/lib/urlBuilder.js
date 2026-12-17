// Maqam – Rental Gate Inventory Sync | Strict URL Builder & Safe HTTP Error Classifier (Chrome MV3)
// Guarantees:
// - HTTP Method is strictly separated from Path (blocks GET/POST/PUT/PATCH/DELETE inside Path)
// - Rejects leading/trailing/internal spaces and invalid URI chars
// - Uses WHATWG URL & URLSearchParams and prevents duplicate /api prefixes
// - Distinguishes URL errors vs Auth errors (including HTTP 500 "Access Denied") vs Transient 502/503/504 vs genuine 500
// - Never logs Tokens, Cookies, or Authorization headers

export const PLATFORM_PROFILES = {
  maqam: {
    id: 'maqam',
    labelAr: 'نظام المقام (Al Maqam)',
    adminPortalUrl: 'https://admin.almaqamrc.com.sa/cars',
    defaultBaseUrl: 'https://elmakam.net/api',
    defaultReadMethod: 'GET',
    defaultReadPath: '/cars/admin-filter/availability-count',
    defaultQueryParams: { page: 0, size: 50 },
    allowedHosts: new Set(['elmakam.net', 'admin.almaqamrc.com.sa']),
  },
  rentalgate: {
    id: 'rentalgate',
    labelAr: 'نظام Rental Gate',
    adminPortalUrl: 'https://vendor.rentalgate.net/',
    defaultBaseUrl: 'https://api.rentalgate.net/api',
    defaultReadMethod: 'GET',
    defaultReadPath: '/cars/search',
    defaultQueryParams: { page: 0, size: 20 },
    allowedHosts: new Set([
      'api.rentalgate.net',
      'vendor.rentalgate.net',
      'admin.rentalgate.net',
    ]),
  },
};

const HTTP_METHOD_PREFIX_REGEX = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)(?:\s+|$)/i;
const INVALID_URI_CHARS_REGEX = /[<>"'|\\^`\u0000-\u001F\u007F]/;
const ACCESS_DENIED_BODY_REGEX =
  /\b(access\s*denied|unauthorized|unauthenticated|forbidden|invalid\s*token|expired\s*token|jwt|full\s*authentication\s*is\s*required|not\s*authenticated)\b/i;

function isEmptyOrNullishLiteral(value) {
  if (value === null || value === undefined) return true;
  const trimmed = String(value).trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return lower === 'undefined' || lower === 'null' || lower === 'nan';
}

export function splitAccidentalMethodAndPath(rawInput) {
  const original = String(rawInput ?? '');
  const hadLeadingOrTrailingSpaces = original !== original.trim();
  let working = original.trim();
  let detectedMethod = null;

  const methodMatch = working.match(/^(GET|POST|PUT|PATCH|DELETE)\s+(.+)$/i);
  if (methodMatch) {
    detectedMethod = methodMatch[1].toUpperCase();
    working = methodMatch[2].trim();
  }

  const queryParams = {};
  let cleanPath = working;

  if (/^https?:\/\//i.test(working)) {
    try {
      const parsed = new URL(working);
      cleanPath = parsed.pathname;
      parsed.searchParams.forEach((v, k) => {
        queryParams[k] = v;
      });
    } catch {
      // Leave cleanPath as-is
    }
  } else {
    const qIndex = working.indexOf('?');
    if (qIndex >= 0) {
      cleanPath = working.slice(0, qIndex).trim();
      const qs = working.slice(qIndex + 1).trim();
      new URLSearchParams(qs).forEach((v, k) => {
        queryParams[k] = v;
      });
    }
  }

  if (cleanPath && !cleanPath.startsWith('/')) {
    cleanPath = `/${cleanPath}`;
  }

  return {
    detectedMethod,
    cleanPath,
    queryParams,
    hadLeadingOrTrailingSpaces,
  };
}

export function sanitizeDiagnosticText(message, secrets = []) {
  let safe = String(message || '');
  for (const s of secrets) {
    const trimmed = String(s || '').trim();
    if (trimmed.length >= 6) {
      safe = safe.split(trimmed).join('[REDACTED]');
    }
  }
  safe = safe.replace(/(Bearer|Token|Basic)\s+[A-Za-z0-9._\-+/=]{6,}/gi, '$1 [REDACTED]');
  safe = safe.replace(
    /(Cookie|Set-Cookie|X-API-Key|X-Auth-Token|Authorization)\s*[:=]\s*[^\r\n;]+/gi,
    '$1: [REDACTED]'
  );
  safe = safe.replace(
    /([?&](?:token|access_token|api_key|apikey|cookie|session|auth|jwt)=)[^&\s]+/gi,
    '$1[REDACTED]'
  );
  safe = safe.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');
  return safe;
}

function mergePathSegments(basePathname, rawEndpointPathname) {
  const baseSegments = basePathname.split('/').filter(Boolean);
  const endpointSegments = rawEndpointPathname.split('/').filter(Boolean);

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
 * @param {{
 *   service: string;
 *   baseUrl: string | null | undefined;
 *   endpointPath: string | null | undefined;
 *   method?: string | null;
 *   pathParams?: Record<string, string | number | null | undefined> | null;
 *   queryParams?: Record<string, string | number | null | undefined> | null;
 * }} input
 */
export function buildValidatedApiUrl({
  service,
  baseUrl,
  endpointPath,
  method = 'GET',
  pathParams = null,
  queryParams = null,
}) {
  const profile = PLATFORM_PROFILES[service];
  if (!profile) {
    return {
      ok: false,
      service: String(service || 'unknown'),
      code: 'INVALID_BASE_URL',
      endpoint: String(endpointPath || ''),
      error: 'خدمة API غير معروفة.',
    };
  }

  const warnings = [];
  const rawMethod = String(method || 'GET').trim().toUpperCase();
  const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
  if (!allowedMethods.has(rawMethod)) {
    return {
      ok: false,
      service,
      code: 'INVALID_METHOD',
      endpoint: String(endpointPath || ''),
      error: `طريقة HTTP غير صالحة (${rawMethod}).`,
    };
  }

  if (isEmptyOrNullishLiteral(baseUrl)) {
    return {
      ok: false,
      service,
      code: 'MISSING_BASE_URL',
      endpoint: String(endpointPath || ''),
      error: `رابط Base URL الخاص بـ ${profile.labelAr} فارغ أو غير محدد (undefined/null).`,
    };
  }

  const rawBaseStr = String(baseUrl);
  if (rawBaseStr !== rawBaseStr.trim()) {
    warnings.push('تمت إزالة مسافات زائدة من بداية أو نهاية Base URL.');
  }

  let parsedBase;
  try {
    parsedBase = new URL(rawBaseStr.trim());
  } catch {
    return {
      ok: false,
      service,
      code: 'INVALID_BASE_URL',
      endpoint: String(endpointPath || ''),
      error: `صيغة Base URL غير صالحة لـ ${profile.labelAr}: تأكد من بدء الرابط بـ https://.`,
    };
  }

  if (parsedBase.protocol !== 'https:') {
    return {
      ok: false,
      service,
      code: 'INSECURE_PROTOCOL',
      endpoint: String(endpointPath || ''),
      error: `مرفوض أمنياً لـ ${profile.labelAr}: يجب استخدام بروتوكول HTTPS فقط.`,
    };
  }

  if (!profile.allowedHosts.has(parsedBase.hostname.toLowerCase())) {
    return {
      ok: false,
      service,
      code: 'HOST_NOT_ALLOWED',
      endpoint: String(endpointPath || ''),
      error: `النطاق (${parsedBase.hostname}) غير مصرح به لـ ${profile.labelAr}. النطاقات المسموحة: ${Array.from(profile.allowedHosts).join('، ')}.`,
    };
  }

  if (isEmptyOrNullishLiteral(endpointPath)) {
    return {
      ok: false,
      service,
      code: 'MISSING_ENDPOINT',
      endpoint: '',
      error: `مسار الطلب (Path) لـ ${profile.labelAr} فارغ أو غير محدد (undefined/null). يرجى إدخال المسار الفعلي مثل ${profile.defaultReadPath}.`,
    };
  }

  const originalEndpoint = String(endpointPath);
  const trimmedEndpoint = originalEndpoint.trim();

  if (originalEndpoint !== trimmedEndpoint) {
    return {
      ok: false,
      service,
      code: 'INVALID_PATH_WHITESPACE',
      endpoint: originalEndpoint,
      error: `مسار الطلب (Path) يحتوي على مسافات غير صالحة في البداية أو النهاية. استخدم مساراً نظيفاً مثل ${profile.defaultReadPath}.`,
    };
  }

  const methodPrefixMatch = trimmedEndpoint.match(HTTP_METHOD_PREFIX_REGEX);
  if (methodPrefixMatch) {
    const foundVerb = methodPrefixMatch[1].toUpperCase();
    return {
      ok: false,
      service,
      code: 'HTTP_METHOD_IN_PATH',
      endpoint: trimmedEndpoint,
      error: `يُمنع إدخال طريقة HTTP (${foundVerb}) داخل حقل المسار (Path). افصل Method عن Path تماماً بحيث يحتوي حقل المسار على المسار فقط مثل ${profile.defaultReadPath}.`,
    };
  }

  if (/[\s\r\n\t]/.test(trimmedEndpoint)) {
    return {
      ok: false,
      service,
      code: 'INVALID_PATH_WHITESPACE',
      endpoint: trimmedEndpoint,
      error: `المسار يحتوي على مسافات غير صالحة داخل النص (${trimmedEndpoint}).`,
    };
  }

  let rawEndpoint = trimmedEndpoint;

  if (pathParams && typeof pathParams === 'object') {
    for (const [paramKey, paramVal] of Object.entries(pathParams)) {
      const placeholderRegex = new RegExp(`\\{\\{\\s*${paramKey}\\s*\\}\\}`, 'g');
      if (placeholderRegex.test(rawEndpoint)) {
        if (isEmptyOrNullishLiteral(paramVal)) {
          return {
            ok: false,
            service,
            code: 'INVALID_PATH_PARAM',
            endpoint: rawEndpoint,
            error: `قيمة المعامل (${paramKey}) في مسار ${profile.labelAr} فارغة أو undefined.`,
          };
        }
        rawEndpoint = rawEndpoint.replace(placeholderRegex, encodeURIComponent(String(paramVal).trim()));
      }
    }
  }

  if (/\{\{[^}]+\}\}/.test(rawEndpoint)) {
    return {
      ok: false,
      service,
      code: 'UNRESOLVED_PLACEHOLDER',
      endpoint: rawEndpoint,
      error: `يحتوي مسار ${profile.labelAr} على متغير غير معبأ (${rawEndpoint.match(/\{\{[^}]+\}\}/)?.[0]}).`,
    };
  }

  if (INVALID_URI_CHARS_REGEX.test(rawEndpoint) || /[{}]/.test(rawEndpoint)) {
    return {
      ok: false,
      service,
      code: 'INVALID_PATH',
      endpoint: rawEndpoint,
      error: `المسار يحتوي على رموز غير صالحة في URL (${rawEndpoint}).`,
    };
  }

  let endpointPathname = rawEndpoint;
  const embeddedQueryParams = new URLSearchParams();

  if (/^https?:\/\//i.test(rawEndpoint)) {
    let pastedUrl;
    try {
      pastedUrl = new URL(rawEndpoint);
    } catch {
      return {
        ok: false,
        service,
        code: 'INVALID_PATH',
        endpoint: rawEndpoint,
        error: `المسار المدخل لـ ${profile.labelAr} يحتوي على رابط غير صالح.`,
      };
    }
    if (pastedUrl.origin.toLowerCase() !== parsedBase.origin.toLowerCase()) {
      return {
        ok: false,
        service,
        code: 'HOST_NOT_ALLOWED',
        endpoint: pastedUrl.pathname,
        error: `المسار المدخل ينتمي إلى نطاق مختلف (${pastedUrl.hostname}) عن Base URL (${parsedBase.hostname}). افصل إعدادات المقام عن Rental Gate.`,
      };
    }
    endpointPathname = pastedUrl.pathname;
    pastedUrl.searchParams.forEach((v, k) => embeddedQueryParams.set(k, v));
    warnings.push('تم استخلاص المسار تلقائياً من الرابط الكامل لمنع تكرار النطاق في URL.');
  } else {
    if (/^\/\//.test(rawEndpoint)) {
      return {
        ok: false,
        service,
        code: 'INVALID_PATH',
        endpoint: rawEndpoint,
        error: `المسار يبدأ ببادئة غير صالحة (//). يجب أن يبدأ بـ / فقط مثل ${profile.defaultReadPath}.`,
      };
    }
    const qIndex = rawEndpoint.indexOf('?');
    if (qIndex >= 0) {
      endpointPathname = rawEndpoint.slice(0, qIndex);
      const rawQuery = rawEndpoint.slice(qIndex + 1);
      new URLSearchParams(rawQuery).forEach((v, k) => embeddedQueryParams.set(k, v));
    }
  }

  const rawSegments = endpointPathname.split('/').filter(Boolean);
  if (rawSegments.length === 0) {
    return {
      ok: false,
      service,
      code: 'MISSING_ENDPOINT',
      endpoint: endpointPathname,
      error: `مسار الطلب (Path) لـ ${profile.labelAr} فارغ بعد التنظيف.`,
    };
  }

  for (const seg of rawSegments) {
    const lowerSeg = seg.toLowerCase();
    if (seg === '..' || seg === '.' || lowerSeg === 'undefined' || lowerSeg === 'null') {
      return {
        ok: false,
        service,
        code: 'INVALID_PATH',
        endpoint: endpointPathname,
        error: `المسار يحتوي على جزء غير صالح (${seg}) مما يسبب خطأ Invalid path specified in request URL.`,
      };
    }
  }

  const { mergedPathname, deduplicated } = mergePathSegments(parsedBase.pathname, endpointPathname);
  if (deduplicated) {
    warnings.push('تم منع تكرار بادئة /api تلقائياً عند دمج Base URL مع المسار.');
  }

  let finalUrl;
  try {
    finalUrl = new URL(mergedPathname, parsedBase.origin);
  } catch {
    return {
      ok: false,
      service,
      code: 'INVALID_PATH',
      endpoint: mergedPathname,
      error: `تعذر تكوين رابط صالح باستخدام URL constructor لمسار ${profile.labelAr}.`,
    };
  }

  const finalSearchParams = new URLSearchParams();
  parsedBase.searchParams.forEach((v, k) => finalSearchParams.set(k, v));
  embeddedQueryParams.forEach((v, k) => finalSearchParams.set(k, v));
  if (queryParams && typeof queryParams === 'object') {
    for (const [k, v] of Object.entries(queryParams)) {
      if (isEmptyOrNullishLiteral(v)) {
        return {
          ok: false,
          service,
          code: 'INVALID_PATH_PARAM',
          endpoint: mergedPathname,
          error: `قيمة معامل الاستعلام (${k}) غير صالحة (undefined/null).`,
        };
      }
      finalSearchParams.set(k, String(v).trim());
    }
  }
  finalUrl.search = finalSearchParams.toString();

  if (
    finalUrl.protocol !== 'https:' ||
    !profile.allowedHosts.has(finalUrl.hostname.toLowerCase()) ||
    finalUrl.pathname.includes('//')
  ) {
    return {
      ok: false,
      service,
      code: 'INVALID_PATH',
      endpoint: finalUrl.pathname,
      error: `الرابط النهائي لم يجتز التحقق الأمني وصحة المسار لـ ${profile.labelAr}.`,
    };
  }

  const cleanBasePathname = parsedBase.pathname.replace(/\/+$/, '') || '/';
  const normalizedBaseUrl =
    cleanBasePathname === '/'
      ? parsedBase.origin
      : `${parsedBase.origin}${cleanBasePathname}`;

  const queryMap = {};
  finalUrl.searchParams.forEach((v, k) => {
    queryMap[k] = v;
  });

  return {
    ok: true,
    service,
    method: rawMethod,
    url: finalUrl.toString(),
    origin: finalUrl.origin,
    baseUrl: normalizedBaseUrl,
    pathname: finalUrl.pathname,
    endpointPath: `${finalUrl.pathname}${finalUrl.search}`,
    queryParams: queryMap,
    normalizedBaseUrl,
    warnings,
  };
}

export function classifyHttpStatusError({
  service,
  method,
  endpoint,
  status,
  contentType = '',
  serverDetail = '',
  secrets = [],
}) {
  const safeMethod = String(method || 'GET').toUpperCase();
  const safeEndpoint = sanitizeDiagnosticText(endpoint || '/', secrets);
  const serviceLabel =
    service === 'maqam'
      ? 'نظام المقام'
      : service === 'rentalgate'
        ? 'Rental Gate'
        : 'لوحة Vercel';

  const safeDetail = serverDetail
    ? sanitizeDiagnosticText(String(serverDetail).slice(0, 220), secrets)
    : '';

  let explanation;
  let category = 'server_error';
  let authExpired = false;
  let retryable = false;

  switch (status) {
    case 400:
      category = 'url_error';
      explanation =
        'خطأ في تركيب الرابط أو المعاملات (HTTP 400): المسار (Path) أو معاملات الاستعلام غير مقبولة. تأكد من فصل Method عن Path وعدم وجود مسافات أو تكرار /api.';
      break;
    case 401:
      category = 'auth_error';
      authExpired = true;
      explanation =
        'خطأ مصادقة (HTTP 401 Unauthorized): الطلب غير مصادق عليه أو بيانات الاعتماد منتهية الصلاحية. تحقق من آلية المصادقة الفعلية (Bearer / Token / X-API-Key / Cookie).';
      break;
    case 403:
      category = 'auth_error';
      authExpired = true;
      explanation =
        'رفض صلاحية أو مصادقة مطلوبة (HTTP 403 Forbidden): الخادم استلم المسار الصحيح لكنه رفض الوصول بدون مصادقة صالحة أو بسبب آلية مصادقة غير مطابقة.';
      break;
    case 404:
      category = 'url_error';
      explanation =
        'المسار غير موجود (HTTP 404 Not Found): عنوان الـ Endpoint غير صحيح أو غير موجود على هذا الخادم. راجع طلبات Network الفعلية أو توثيق API الرسمي.';
      break;
    case 429:
      category = 'rate_limit';
      retryable = true;
      explanation =
        'تجاوز حد الطلبات (HTTP 429): أُرسلت طلبات كثيرة مؤقتاً. ستتوقف العملية بأمان دون تعديل المخزون.';
      break;
    case 502:
    case 503:
    case 504:
      category = 'transient_server_error';
      retryable = true;
      explanation = `خطأ خادم مؤقت (HTTP ${status}): الخدمة غير متاحة مؤقتاً وتمت محاولة إعادة محدودة دون تعديل أي بيانات مخزون.`;
      break;
    default:
      if (status >= 500) {
        if (ACCESS_DENIED_BODY_REGEX.test(safeDetail)) {
          category = 'auth_error';
          authExpired = true;
          retryable = false;
          explanation = `خطأ مصادقة/صلاحيات مُرجع برمز HTTP ${status} (Access Denied): الرابط والمسار صحيحان ووصلا للخادم، لكن خادم المنصة يرفض الطلب غير المصادق عليه برسالة Access Denied. تحقق من ترويسة المصادقة أو جلسة الإدارة الفعلية دون تغيير المسار.`;
        } else {
          category = 'server_error';
          retryable = false;
          explanation = `خطأ داخلي في خادم المنصة (HTTP ${status}): لم يتم تعديل أي بيانات مخزون. راجع Response Body وHeaders المطلوبة مقارنةً بطلب ناجح في Network.`;
        }
      } else {
        category = 'server_error';
        explanation = `استجابة غير متوقعة من الخادم (HTTP ${status}).`;
      }
  }

  const metaPrefix = `[${serviceLabel} · ${safeMethod} ${safeEndpoint}]`;
  const message = safeDetail
    ? `${metaPrefix} ${explanation} — الاستجابة: ${safeDetail}`
    : `${metaPrefix} ${explanation}`;

  return {
    service,
    method: safeMethod,
    endpoint: safeEndpoint,
    status,
    contentType: String(contentType || ''),
    category,
    authExpired,
    retryable,
    message,
    sanitizedBodyDetail: safeDetail,
  };
}

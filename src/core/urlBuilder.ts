/**
 * Strict URL Builder, Method/Path Separator, Path Deduplicator,
 * Per-Platform Validator & Safe HTTP Error Classifier.
 *
 * Guarantees:
 * - HTTP Method is strictly separated from Path (blocks GET/POST/PUT/PATCH/DELETE inside Path)
 * - Leading/trailing/internal spaces and invalid URI characters are rejected
 * - Constructed strictly with WHATWG URL and URLSearchParams
 * - Deduplicates overlapping /api prefixes (/api + /api/... -> /api/...)
 * - Distinguishes URL errors vs Auth errors (including Spring HTTP 500 "Access Denied") vs Transient 502/503/504 vs genuine 500
 * - Never logs Tokens, Cookies, or Authorization headers
 */

export type PlatformServiceId = 'maqam' | 'rentalgate' | 'vercel';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type AuthScheme =
  | 'unverified'
  | 'none'
  | 'bearer'
  | 'basic'
  | 'token'
  | 'x-api-key'
  | 'raw-authorization'
  | 'cookie'
  | 'oauth'
  | 'custom';

export type ErrorCategory =
  | 'url_error'
  | 'auth_error'
  | 'transient_server_error'
  | 'server_error'
  | 'rate_limit'
  | 'network_error'
  | 'none';

export interface PlatformApiProfile {
  id: 'maqam' | 'rentalgate';
  labelAr: string;
  adminPortalUrl: string;
  defaultBaseUrl: string;
  defaultReadMethod: 'GET';
  defaultReadPath: string;
  defaultQueryParams: Record<string, string | number>;
  allowedHosts: ReadonlySet<string>;
}

export const PLATFORM_PROFILES: Record<'maqam' | 'rentalgate', PlatformApiProfile> = {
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

export interface ParsedMethodPathHelper {
  detectedMethod: HttpMethod | null;
  cleanPath: string;
  queryParams: Record<string, string>;
  hadLeadingOrTrailingSpaces: boolean;
}

/**
 * Helper used ONLY by UI cleanup tools when a user accidentally pastes "GET /cars/search?page=0&size=20"
 * into a Path field so they can split Method, Path, and Query Params cleanly with 1 click.
 */
export function splitAccidentalMethodAndPath(rawInput: string): ParsedMethodPathHelper {
  const original = String(rawInput ?? '');
  const hadLeadingOrTrailingSpaces = original !== original.trim();
  let working = original.trim();
  let detectedMethod: HttpMethod | null = null;

  const methodMatch = working.match(/^(GET|POST|PUT|PATCH|DELETE)\s+(.+)$/i);
  if (methodMatch) {
    detectedMethod = methodMatch[1].toUpperCase() as HttpMethod;
    working = methodMatch[2].trim();
  }

  const queryParams: Record<string, string> = {};
  let cleanPath = working;

  if (/^https?:\/\//i.test(working)) {
    try {
      const parsed = new URL(working);
      cleanPath = parsed.pathname;
      parsed.searchParams.forEach((v, k) => {
        queryParams[k] = v;
      });
    } catch {
      // Leave cleanPath as-is for validator to catch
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

export interface ParsedEndpointExtraction {
  ok: boolean;
  baseUrl: string;
  path: string;
  method: HttpMethod;
  queryParams: Record<string, string>;
  paginationParams: {
    pageParam: string | null;
    pageValue: string | null;
    sizeParam: string | null;
    sizeValue: string | null;
  };
  warnings: string[];
  error: string | null;
}

/**
 * Checks whether a hostname resolves syntactically to loopback, private, or cloud metadata ranges.
 */
export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '169.254.169.254' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^127\./.test(h) || /^169\.254\./.test(h)) {
    return true;
  }
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

/**
 * Phase 4: Automatic Endpoint Parser.
 * Accepts either a full HTTPS URL, a "METHOD /path?query" string, or a relative path,
 * and cleanly extracts Base URL, deduplicated Path, HTTP Method, Query Params, and Pagination Params.
 */
export function parseEndpointInput(
  rawInput: string,
  service: 'maqam' | 'rentalgate',
  fallbackBaseUrl?: string
): ParsedEndpointExtraction {
  const profile = PLATFORM_PROFILES[service];
  const defaultBase = (fallbackBaseUrl || profile.defaultBaseUrl).trim().replace(/\/+$/, '');
  const warnings: string[] = [];
  const raw = String(rawInput || '').trim();

  if (!raw) {
    return {
      ok: false,
      baseUrl: defaultBase,
      path: '',
      method: 'GET',
      queryParams: {},
      paginationParams: { pageParam: null, pageValue: null, sizeParam: null, sizeValue: null },
      warnings,
      error: 'الرابط أو المسار فارغ.',
    };
  }

  let method: HttpMethod = 'GET';
  let working = raw;
  const methodMatch = working.match(/^(GET|POST|PUT|PATCH|DELETE)\s+(.+)$/i);
  if (methodMatch) {
    method = methodMatch[1].toUpperCase() as HttpMethod;
    working = methodMatch[2].trim();
    warnings.push(`تم فصل طريقة الطلب (${method}) تلقائياً عن المسار لمنع خطأ HTTP 400.`);
  }

  let baseUrl = defaultBase;
  let path = working;
  const queryParams: Record<string, string> = {};

  if (/^https?:\/\//i.test(working)) {
    try {
      const parsed = new URL(working);
      if (parsed.protocol !== 'https:') {
        return {
          ok: false,
          baseUrl: defaultBase,
          path: '',
          method,
          queryParams: {},
          paginationParams: { pageParam: null, pageValue: null, sizeParam: null, sizeValue: null },
          warnings,
          error: 'يُسمح ببروتوكول HTTPS فقط.',
        };
      }
      if (isPrivateOrLoopbackHost(parsed.hostname) || !profile.allowedHosts.has(parsed.hostname.toLowerCase())) {
        return {
          ok: false,
          baseUrl: defaultBase,
          path: '',
          method,
          queryParams: {},
          paginationParams: { pageParam: null, pageValue: null, sizeParam: null, sizeValue: null },
          warnings,
          error: `النطاق (${parsed.hostname}) غير مصرح به لمنصة ${profile.labelAr}.`,
        };
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments[0]?.toLowerCase() === 'api') {
        let apiPrefixCount = 0;
        while (segments[apiPrefixCount]?.toLowerCase() === 'api') {
          apiPrefixCount++;
        }
        if (apiPrefixCount > 1) {
          warnings.push('تمت إزالة تكرار /api/api من الرابط تلقائياً.');
        }
        baseUrl = `${parsed.origin}/api`;
        path = '/' + segments.slice(apiPrefixCount).join('/');
      } else {
        baseUrl = parsed.origin;
        path = parsed.pathname;
      }
      parsed.searchParams.forEach((v, k) => {
        queryParams[k] = v;
      });
    } catch {
      return {
        ok: false,
        baseUrl: defaultBase,
        path: '',
        method,
        queryParams: {},
        paginationParams: { pageParam: null, pageValue: null, sizeParam: null, sizeValue: null },
        warnings,
        error: 'تعذر تحليل الرابط المدخل باستخدام URL constructor.',
      };
    }
  } else {
    const qIndex = working.indexOf('?');
    if (qIndex >= 0) {
      path = working.slice(0, qIndex).trim();
      new URLSearchParams(working.slice(qIndex + 1).trim()).forEach((v, k) => {
        queryParams[k] = v;
      });
    }
    if (path && !path.startsWith('/')) path = `/${path}`;
    if (/^(\/api)+(\/|$)/i.test(path) && /\/api$/i.test(baseUrl)) {
      path = path.replace(/^(\/api)+/i, '') || '/';
      warnings.push('تم إزالة تكرار /api تلقائياً.');
    }
  }

  const pageParam =
    'page' in queryParams
      ? 'page'
      : 'pageNumber' in queryParams
        ? 'pageNumber'
        : 'offset' in queryParams
          ? 'offset'
          : null;
  const sizeParam =
    'size' in queryParams
      ? 'size'
      : 'limit' in queryParams
        ? 'limit'
        : 'per_page' in queryParams
          ? 'per_page'
          : 'pageSize' in queryParams
            ? 'pageSize'
            : null;

  return {
    ok: true,
    baseUrl,
    path: path || '/',
    method,
    queryParams,
    paginationParams: {
      pageParam,
      pageValue: pageParam ? queryParams[pageParam] : null,
      sizeParam,
      sizeValue: sizeParam ? queryParams[sizeParam] : null,
    },
    warnings,
    error: null,
  };
}

export interface BuildApiUrlInput {
  service: 'maqam' | 'rentalgate';
  baseUrl: string | null | undefined;
  endpointPath: string | null | undefined;
  method?: string | null;
  pathParams?: Record<string, string | number | null | undefined>;
  queryParams?: Record<string, string | number | null | undefined>;
}

export interface BuildApiUrlSuccess {
  ok: true;
  service: 'maqam' | 'rentalgate';
  method: HttpMethod;
  url: string;
  origin: string;
  baseUrl: string;
  pathname: string;
  endpointPath: string;
  queryParams: Record<string, string>;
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
    | 'HTTP_METHOD_IN_PATH'
    | 'INVALID_METHOD'
    | 'INVALID_PATH_WHITESPACE'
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
export function sanitizeDiagnosticText(
  message: string,
  secrets: Array<string | null | undefined> = []
): string {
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
  // Redact JWT-looking tokens (header.payload.signature)
  safe = safe.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');
  return safe;
}

/**
 * Removes overlapping base-path prefixes to prevent `/api/api/...`.
 */
function mergePathSegments(
  basePathname: string,
  rawEndpointPathname: string
): {
  mergedPathname: string;
  deduplicated: boolean;
} {
  const baseSegments = basePathname.split('/').filter(Boolean);
  const endpointSegments = rawEndpointPathname.split('/').filter(Boolean);

  let overlap = 0;
  const maxCheck = Math.min(baseSegments.length, endpointSegments.length);
  for (let len = maxCheck; len >= 1; len--) {
    let matches = true;
    for (let i = 0; i < len; i++) {
      if (
        baseSegments[baseSegments.length - len + i].toLowerCase() !==
        endpointSegments[i].toLowerCase()
      ) {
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
 * Builds and strictly validates a request URL using WHATWG URL and URLSearchParams.
 */
export function buildValidatedApiUrl(input: BuildApiUrlInput): BuildApiUrlResult {
  const profile = PLATFORM_PROFILES[input.service];
  const warnings: string[] = [];

  // 0. Validate explicit HTTP Method (strictly separate from Path)
  const rawMethod = String(input.method || 'GET').trim().toUpperCase();
  const allowedMethods: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
  if (!allowedMethods.has(rawMethod)) {
    return {
      ok: false,
      service: input.service,
      code: 'INVALID_METHOD',
      endpoint: String(input.endpointPath || ''),
      error: `طريقة HTTP غير صالحة (${rawMethod}). الطرق المدعومة: GET, POST, PUT, PATCH, DELETE.`,
    };
  }
  const validatedMethod = rawMethod as HttpMethod;

  // 1. Validate Base URL
  if (isEmptyOrNullishLiteral(input.baseUrl)) {
    return {
      ok: false,
      service: input.service,
      code: 'MISSING_BASE_URL',
      endpoint: String(input.endpointPath || ''),
      error: `رابط Base URL الخاص بـ ${profile.labelAr} فارغ أو غير محدد (undefined/null).`,
    };
  }

  const rawBaseStr = String(input.baseUrl);
  if (rawBaseStr !== rawBaseStr.trim()) {
    warnings.push('تمت إزالة مسافات زائدة من بداية أو نهاية Base URL.');
  }

  let parsedBase: URL;
  try {
    parsedBase = new URL(rawBaseStr.trim());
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

  // 2. Validate Endpoint Path (strictly disallowing HTTP verbs, spaces, and invalid chars)
  if (isEmptyOrNullishLiteral(input.endpointPath)) {
    return {
      ok: false,
      service: input.service,
      code: 'MISSING_ENDPOINT',
      endpoint: '',
      error: `مسار الطلب (Path) لـ ${profile.labelAr} فارغ أو غير محدد (undefined/null). يرجى إدخال المسار الفعلي مثل ${profile.defaultReadPath}.`,
    };
  }

  const originalEndpoint = String(input.endpointPath);
  const trimmedEndpoint = originalEndpoint.trim();

  // Check leading/trailing whitespace explicitly
  if (originalEndpoint !== trimmedEndpoint) {
    return {
      ok: false,
      service: input.service,
      code: 'INVALID_PATH_WHITESPACE',
      endpoint: originalEndpoint,
      error: `مسار الطلب (Path) يحتوي على مسافات غير صالحة في البداية أو النهاية. يرجى إزالة المسافات واستخدام مسار نظيف مثل ${profile.defaultReadPath}.`,
    };
  }

  // Strictly block HTTP method prefix inside Path (e.g., "GET /cars/search", "POST /cars", "PATCH /cars/1")
  const methodPrefixMatch = trimmedEndpoint.match(HTTP_METHOD_PREFIX_REGEX);
  if (methodPrefixMatch) {
    const foundVerb = methodPrefixMatch[1].toUpperCase();
    return {
      ok: false,
      service: input.service,
      code: 'HTTP_METHOD_IN_PATH',
      endpoint: trimmedEndpoint,
      error: `يُمنع إدخال طريقة HTTP (${foundVerb}) داخل حقل المسار (Path). افصل Method عن Path تماماً بحيث يحتوي حقل المسار على المسار فقط مثل ${profile.defaultReadPath}.`,
    };
  }

  // Reject any internal whitespace or control/unsafe characters (excluding {{placeholder}} braces before substitution)
  if (/[\s\r\n\t]/.test(trimmedEndpoint)) {
    return {
      ok: false,
      service: input.service,
      code: 'INVALID_PATH_WHITESPACE',
      endpoint: trimmedEndpoint,
      error: `المسار يحتوي على مسافات غير صالحة داخل النص (${trimmedEndpoint}).`,
    };
  }

  let rawEndpoint = trimmedEndpoint;

  // Substitute template pathParams safely (supports both {{param}} and {param} OpenAPI syntax)
  if (input.pathParams) {
    for (const [paramKey, paramVal] of Object.entries(input.pathParams)) {
      const doubleBraceRegex = new RegExp(`\\{\\{\\s*${paramKey}\\s*\\}\\}`, 'g');
      const singleBraceRegex = new RegExp(`\\{\\s*${paramKey}\\s*\\}`, 'g');
      if (doubleBraceRegex.test(rawEndpoint) || singleBraceRegex.test(rawEndpoint)) {
        if (isEmptyOrNullishLiteral(paramVal)) {
          return {
            ok: false,
            service: input.service,
            code: 'INVALID_PATH_PARAM',
            endpoint: rawEndpoint,
            error: `قيمة المعامل (${paramKey}) في مسار ${profile.labelAr} فارغة أو undefined.`,
          };
        }
        const encoded = encodeURIComponent(String(paramVal).trim());
        rawEndpoint = rawEndpoint
          .replace(doubleBraceRegex, encoded)
          .replace(singleBraceRegex, encoded);
      }
    }
  }

  // Reject any leftover unresolved {{placeholders}} or {placeholders}
  if (/\{\{?[^}]+\}?\}/.test(rawEndpoint)) {
    return {
      ok: false,
      service: input.service,
      code: 'UNRESOLVED_PLACEHOLDER',
      endpoint: rawEndpoint,
      error: `يحتوي مسار ${profile.labelAr} على متغير غير معبأ (${rawEndpoint.match(/\{\{?[^}]+\}?\}/)?.[0]}).`,
    };
  }

  if (INVALID_URI_CHARS_REGEX.test(rawEndpoint) || /[{}]/.test(rawEndpoint)) {
    return {
      ok: false,
      service: input.service,
      code: 'INVALID_PATH',
      endpoint: rawEndpoint,
      error: `المسار يحتوي على رموز غير صالحة في URL (${rawEndpoint}).`,
    };
  }

  // Handle accidental full URL pasted into endpointPath (same origin only)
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
    if (/^\/\//.test(rawEndpoint)) {
      return {
        ok: false,
        service: input.service,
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

  // Reject path traversal or literal undefined/null segments
  const rawSegments = endpointPathname.split('/').filter(Boolean);
  if (rawSegments.length === 0) {
    return {
      ok: false,
      service: input.service,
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
    warnings.push('تم منع تكرار بادئة /api تلقائياً عند دمج Base URL مع المسار.');
  }

  // Construct final URL strictly via WHATWG URL & URLSearchParams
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

  const finalSearchParams = new URLSearchParams();
  parsedBase.searchParams.forEach((v, k) => finalSearchParams.set(k, v));
  embeddedQueryParams.forEach((v, k) => finalSearchParams.set(k, v));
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
      finalSearchParams.set(k, String(v).trim());
    }
  }
  finalUrl.search = finalSearchParams.toString();

  // Final strict sanity check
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

  // Normalize Base URL cleanly without trailing slash duplication (e.g. https://api.rentalgate.net/api)
  const cleanBasePathname = parsedBase.pathname.replace(/\/+$/, '') || '/';
  const normalizedBase =
    cleanBasePathname === '/'
      ? parsedBase.origin
      : `${parsedBase.origin}${cleanBasePathname}`;

  const queryMap: Record<string, string> = {};
  finalUrl.searchParams.forEach((v, k) => {
    queryMap[k] = v;
  });

  return {
    ok: true,
    service: input.service,
    method: validatedMethod,
    url: finalUrl.toString(),
    origin: finalUrl.origin,
    baseUrl: normalizedBase,
    pathname: finalUrl.pathname,
    endpointPath: `${finalUrl.pathname}${finalUrl.search}`,
    queryParams: queryMap,
    normalizedBaseUrl: normalizedBase,
    warnings,
  };
}

export interface HttpErrorDiagnostic {
  service: PlatformServiceId;
  method: string;
  endpoint: string;
  status: number;
  category: ErrorCategory;
  authExpired: boolean;
  retryable: boolean;
  message: string;
  sanitizedBodyDetail: string;
}

const ACCESS_DENIED_BODY_REGEX =
  /\b(access\s*denied|unauthorized|unauthenticated|forbidden|invalid\s*token|expired\s*token|jwt|full\s*authentication\s*is\s*required|not\s*authenticated)\b/i;

/**
 * Classifies HTTP 400, 401, 403, 404, 429, 500, 502, 503, 504 into clear Arabic diagnostics.
 * Explicitly detects Spring Security HTTP 500 {"message":"Access Denied"} as an AUTH error (NOT a transient server outage).
 * Retries are ONLY enabled for transient statuses (502, 503, 504, 429).
 * NEVER logs Tokens, Cookies, or Authorization headers.
 */
export function classifyHttpStatusError(params: {
  service: PlatformServiceId;
  method: string;
  endpoint: string;
  status: number;
  contentType?: string | null;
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
    ? sanitizeDiagnosticText(String(params.serverDetail).slice(0, 220), params.secrets)
    : '';

  let explanation: string;
  let category: ErrorCategory = 'server_error';
  let authExpired = false;
  let retryable = false;

  switch (status) {
    case 400:
      category = 'url_error';
      explanation =
        'خطأ في تركيب الرابط أو المعاملات (HTTP 400): المسار (Path) أو معاملات الاستعلام غير مقبولة. تأكد من فصل Method عن Path وعدم وجود مسافات أو تكرار /api.';
      break;
    case 401: {
      category = 'auth_error';
      authExpired = true;
      const isMalformed = /malformed|invalid\s*jwt|jwt\s*strings|bad\s*token/i.test(safeDetail);
      explanation = isMalformed
        ? 'خطأ في صيغة التوكن (HTTP 401 Token is malformed): التوكن المرسل تالف أو يحتوي على بادئة Bearer مكررة أو مسافات/علامات اقتباس غير صالحة. تحقق من قيمة التوكن ومن آلية المصادقة (Bearer / Token / X-API-Key).'
        : 'خطأ مصادقة (HTTP 401 Unauthorized): الطلب غير مصادق عليه أو بيانات الاعتماد منتهية الصلاحية. تحقق من آلية المصادقة الفعلية (Bearer / Token / X-API-Key / Cookie) من Network.';
      break;
    }
    case 403:
      category = 'auth_error';
      authExpired = true;
      explanation =
        'رفض صلاحية أو مصادقة مطلوبة (HTTP 403 Forbidden): الخادم استلم المسار الصحيح لكنه رفض الوصول بدون مصادقة صالحة أو بسبب آلية مصادقة غير مطابقة. تأكد من نوع الترويسة/الجلسة الفعلية.';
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
        'تجاوز حد الطلبات (HTTP 429 Too Many Requests): أُرسلت طلبات كثيرة مؤقتاً. ستتوقف العملية بأمان دون تعديل أي مخزون.';
      break;
    case 502:
    case 503:
    case 504:
      category = 'transient_server_error';
      retryable = true;
      explanation = `خطأ خادم مؤقت (HTTP ${status}): الخادم غير متاح مؤقتاً وتمت محاولة إعادة محدودة دون تعديل أي بيانات مخزون.`;
      break;
    default:
      if (status >= 500) {
        if (ACCESS_DENIED_BODY_REGEX.test(safeDetail)) {
          category = 'auth_error';
          authExpired = true;
          retryable = false;
          explanation = `خطأ مصادقة/صلاحيات مُرجع برمز HTTP ${status} (Access Denied): الرابط والمسار صحيحان ووصلا للخادم، لكن خادم المنصة يرفض الطلب غير المصادق عليه برسالة Access Denied داخل HTTP ${status}. يلزم التحقق من ترويسة المصادقة أو جلسة الإدارة الفعلية دون تعديل المسار.`;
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

  const metaPrefix = `[${serviceLabel} · ${method} ${safeEndpoint}]`;
  const message = safeDetail
    ? `${metaPrefix} ${explanation} — الاستجابة: ${safeDetail}`
    : `${metaPrefix} ${explanation}`;

  return {
    service,
    method,
    endpoint: safeEndpoint,
    status,
    category,
    authExpired,
    retryable,
    message,
    sanitizedBodyDetail: safeDetail,
  };
}

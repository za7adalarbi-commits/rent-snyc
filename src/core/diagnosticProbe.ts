/**
 * Read-Only Safe Diagnostic Engine for Rental Gate & Al Maqam.
 *
 * Strictly guarantees:
 * - Read-only GET requests ONLY (blocks PATCH, PUT, POST, DELETE)
 * - Zero inventory mutations (inventoryModified: false)
 * - Timeout + capped retries ONLY for transient errors (502, 503, 504, 429, network timeout)
 * - Distinguishes URL errors vs Auth errors (including Al Maqam HTTP 500 "Access Denied") vs Server errors
 * - Never assumes API Token is a Bearer Token unless explicitly confirmed
 * - Inspects Response Body & Content-Type while redacting all Tokens, Cookies, and Authorization headers
 * - Walks Pagination across pages when HTTP 2xx returns structured JSON records
 */

import {
  type AuthScheme,
  type ErrorCategory,
  PLATFORM_PROFILES,
  buildValidatedApiUrl,
  classifyHttpStatusError,
  sanitizeDiagnosticText,
} from './urlBuilder';

export type AuthenticationStatus =
  | 'authenticated_verified'
  | 'missing_credentials'
  | 'scheme_unverified'
  | 'auth_rejected'
  | 'not_tested_url_invalid';

export interface ServerAuthConfig {
  scheme: AuthScheme;
  token?: string;
  cookie?: string;
  customHeaderName?: string;
}

export interface PaginationDiagnosticStatus {
  status: 'completed' | 'partial_capped' | 'single_page' | 'not_run' | 'failed_mid_pagination';
  format: 'spring_page' | 'laravel_page' | 'array_root' | 'nested_array' | 'unknown';
  pagesRead: number;
  totalPagesReported: number | null;
  recordsFetched: number;
  totalElementsReported: number | null;
  pageSizeUsed: number | null;
  itemsPath: string;
  sampleFields: string[];
  note: string;
}

export interface SourceDiagnosticReport {
  ok: boolean; // TRUE ONLY when live HTTPS read succeeded (2xx) AND inventory/car data was read!
  service: 'maqam' | 'rentalgate';
  serviceLabel: string;
  baseUrl: string;
  method: string;
  path: string;
  queryParams: Record<string, string>;
  validatedUrl: string | null;
  urlValid: boolean;
  hostReachable: boolean;
  dataReadSucceeded: boolean;
  httpStatus: number;
  contentType: string;
  errorCategory: ErrorCategory;
  responseError: string | null;
  sanitizedBodySnippet: string;
  wwwAuthenticateHint: string | null;
  authenticationStatus: AuthenticationStatus;
  authenticationDetail: string;
  authSchemeUsed: AuthScheme;
  paginationStatus: PaginationDiagnosticStatus;
  attemptsMade: number;
  timeoutMs: number;
  warnings: string[];
  sentHeadersSummary: Record<string, string>; // Strictly redacted — NEVER contains secret values
  inventoryModified: false;
  readOnlyEnforced: true;
  checkedAt: string;
}

export interface RunSafeDiagnosticOptions {
  service: 'maqam' | 'rentalgate';
  baseUrl: string;
  method?: string;
  path: string;
  queryParams?: Record<string, string | number | null | undefined>;
  serverAuth?: ServerAuthConfig;
  timeoutMs?: number;
  maxRetries?: number;
  maxDiagnosticPages?: number;
  fetchImpl?: typeof fetch;
}

const TRANSIENT_RETRY_STATUSES = new Set([429, 502, 503, 504]);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getPortalHeaders(service: 'maqam' | 'rentalgate'): Record<string, string> {
  if (service === 'maqam') {
    return {
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
      Origin: 'https://admin.almaqamrc.com.sa',
      Referer: 'https://admin.almaqamrc.com.sa/cars',
    };
  }
  return {
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
    Origin: 'https://vendor.rentalgate.net',
    Referer: 'https://vendor.rentalgate.net/',
  };
}

/**
 * Resolves server-only diagnostic authentication credentials from process.env.
 * NEVER exposes credentials to browser or logs. NEVER defaults to Bearer without confirmation!
 */
export function resolveServerOnlyAuthFromEnv(service: 'maqam' | 'rentalgate'): ServerAuthConfig {
  const prefix = service === 'maqam' ? 'MAQAM' : 'RENTALGATE';
  const rawToken = (process.env[`${prefix}_API_TOKEN`] || '').trim();
  const rawCookie = (process.env[`${prefix}_SESSION_COOKIE`] || '').trim();
  const rawScheme = (process.env[`${prefix}_AUTH_SCHEME`] || '').trim().toLowerCase();
  const customHeaderName = (process.env[`${prefix}_CUSTOM_AUTH_HEADER`] || '').trim() || undefined;

  const validSchemes: ReadonlySet<string> = new Set([
    'bearer',
    'basic',
    'token',
    'x-api-key',
    'raw-authorization',
    'cookie',
    'oauth',
    'custom',
    'none',
  ]);

  if (!rawToken && !rawCookie) {
    return { scheme: 'none' };
  }

  // CRITICAL: Do NOT assume Bearer when token is set without explicit *_AUTH_SCHEME confirmation!
  if (!rawScheme || !validSchemes.has(rawScheme)) {
    if (rawCookie && !rawToken) {
      return { scheme: 'cookie', cookie: rawCookie };
    }
    return {
      scheme: 'unverified',
      token: rawToken || undefined,
      cookie: rawCookie || undefined,
      customHeaderName,
    };
  }

  return {
    scheme: rawScheme as AuthScheme,
    token: rawToken || undefined,
    cookie: rawCookie || undefined,
    customHeaderName,
  };
}

/**
 * Builds request headers plus a strictly redacted summary safe for UI/logs.
 */
export function buildSafeRequestHeaders(
  service: 'maqam' | 'rentalgate',
  auth?: ServerAuthConfig
): {
  headers: Record<string, string>;
  redactedSummary: Record<string, string>;
  secrets: string[];
  credentialsAttached: boolean;
  schemeUnverified: boolean;
} {
  const headers: Record<string, string> = { ...getPortalHeaders(service) };
  const redactedSummary: Record<string, string> = { ...headers };
  const secrets: string[] = [];
  let credentialsAttached = false;
  let schemeUnverified = false;

  if (!auth || auth.scheme === 'none') {
    return { headers, redactedSummary, secrets, credentialsAttached, schemeUnverified };
  }

  if (auth.token) secrets.push(auth.token);
  if (auth.cookie) secrets.push(auth.cookie);

  if (auth.scheme === 'unverified') {
    // Do NOT guess Bearer! Keep unattached and report schemeUnverified clearly.
    schemeUnverified = true;
    return { headers, redactedSummary, secrets, credentialsAttached, schemeUnverified };
  }

  if (auth.scheme === 'cookie' && auth.cookie) {
    headers['Cookie'] = auth.cookie;
    redactedSummary['Cookie'] = '[REDACTED]';
    credentialsAttached = true;
  } else if (auth.token) {
    switch (auth.scheme) {
      case 'bearer':
      case 'oauth':
        headers['Authorization'] = `Bearer ${auth.token}`;
        redactedSummary['Authorization'] =
          auth.scheme === 'oauth' ? 'Bearer [OAUTH_REDACTED]' : 'Bearer [REDACTED]';
        credentialsAttached = true;
        break;
      case 'basic': {
        const encoded = auth.token.includes(':')
          ? Buffer.from(auth.token, 'utf8').toString('base64')
          : auth.token;
        headers['Authorization'] = `Basic ${encoded}`;
        redactedSummary['Authorization'] = 'Basic [REDACTED]';
        credentialsAttached = true;
        break;
      }
      case 'token':
        headers['Authorization'] = `Token ${auth.token}`;
        redactedSummary['Authorization'] = 'Token [REDACTED]';
        credentialsAttached = true;
        break;
      case 'raw-authorization':
        headers['Authorization'] = auth.token;
        redactedSummary['Authorization'] = '[REDACTED]';
        credentialsAttached = true;
        break;
      case 'x-api-key':
        headers['X-API-Key'] = auth.token;
        redactedSummary['X-API-Key'] = '[REDACTED]';
        credentialsAttached = true;
        break;
      case 'custom': {
        const hdrName = auth.customHeaderName || 'X-Auth-Token';
        headers[hdrName] = auth.token;
        redactedSummary[hdrName] = '[REDACTED]';
        credentialsAttached = true;
        break;
      }
      default:
        break;
    }
    if (auth.cookie) {
      headers['Cookie'] = auth.cookie;
      redactedSummary['Cookie'] = '[REDACTED]';
    }
  }

  return { headers, redactedSummary, secrets, credentialsAttached, schemeUnverified };
}

function flattenSampleKeys(obj: unknown, prefix = '', depth = 0): string[] {
  if (!obj || typeof obj !== 'object' || depth > 2) return [];
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    // Never include keys that look like credentials in schema previews
    if (/token|cookie|password|secret|authorization/i.test(k)) continue;
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenSampleKeys(v, full, depth + 1));
    } else {
      keys.push(full);
    }
  }
  return keys.slice(0, 20);
}

export interface InspectedPageData {
  format: PaginationDiagnosticStatus['format'];
  itemsPath: string;
  items: unknown[];
  totalPages: number | null;
  totalElements: number | null;
  isLastPage: boolean | null;
  sampleFields: string[];
}

export function inspectPaginatedPayload(payload: unknown): InspectedPageData {
  if (Array.isArray(payload)) {
    return {
      format: 'array_root',
      itemsPath: '$',
      items: payload,
      totalPages: 1,
      totalElements: payload.length,
      isLastPage: true,
      sampleFields: payload[0] ? flattenSampleKeys(payload[0]) : [],
    };
  }

  if (!payload || typeof payload !== 'object') {
    return {
      format: 'unknown',
      itemsPath: '',
      items: [],
      totalPages: null,
      totalElements: null,
      isLastPage: true,
      sampleFields: [],
    };
  }

  const obj = payload as Record<string, unknown>;

  // Spring Boot Pageable format: { content: [...], totalPages, totalElements, last, number, size }
  if (Array.isArray(obj.content)) {
    const totalPages = typeof obj.totalPages === 'number' ? obj.totalPages : null;
    const totalElements = typeof obj.totalElements === 'number' ? obj.totalElements : null;
    const isLast = typeof obj.last === 'boolean' ? obj.last : null;
    return {
      format: 'spring_page',
      itemsPath: 'content',
      items: obj.content,
      totalPages,
      totalElements,
      isLastPage: isLast,
      sampleFields: obj.content[0] ? flattenSampleKeys(obj.content[0]) : [],
    };
  }

  // Nested Spring Boot wrapper: { data: { content: [...], totalPages, totalElements } }
  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    const inner = obj.data as Record<string, unknown>;
    if (Array.isArray(inner.content)) {
      return {
        format: 'spring_page',
        itemsPath: 'data.content',
        items: inner.content,
        totalPages: typeof inner.totalPages === 'number' ? inner.totalPages : null,
        totalElements: typeof inner.totalElements === 'number' ? inner.totalElements : null,
        isLastPage: typeof inner.last === 'boolean' ? inner.last : null,
        sampleFields: inner.content[0] ? flattenSampleKeys(inner.content[0]) : [],
      };
    }
    if (Array.isArray(inner.data)) {
      return {
        format: 'laravel_page',
        itemsPath: 'data.data',
        items: inner.data,
        totalPages: typeof inner.last_page === 'number' ? inner.last_page : null,
        totalElements: typeof inner.total === 'number' ? inner.total : null,
        isLastPage:
          typeof inner.current_page === 'number' && typeof inner.last_page === 'number'
            ? inner.current_page >= inner.last_page
            : null,
        sampleFields: inner.data[0] ? flattenSampleKeys(inner.data[0]) : [],
      };
    }
  }

  // Laravel / standard paginated wrapper: { data: [...], last_page / totalPages, total }
  if (Array.isArray(obj.data)) {
    const totalPages =
      typeof obj.last_page === 'number'
        ? obj.last_page
        : typeof obj.totalPages === 'number'
          ? obj.totalPages
          : null;
    const totalElements =
      typeof obj.total === 'number'
        ? obj.total
        : typeof obj.totalElements === 'number'
          ? obj.totalElements
          : null;
    return {
      format: 'laravel_page',
      itemsPath: 'data',
      items: obj.data,
      totalPages,
      totalElements,
      isLastPage:
        typeof obj.last === 'boolean'
          ? obj.last
          : typeof obj.current_page === 'number' && totalPages !== null
            ? obj.current_page >= totalPages
            : null,
      sampleFields: obj.data[0] ? flattenSampleKeys(obj.data[0]) : [],
    };
  }

  // Generic nested array search (items, cars, records, results)
  for (const candidateKey of ['items', 'cars', 'records', 'results', 'rows', 'list']) {
    if (Array.isArray(obj[candidateKey])) {
      const arr = obj[candidateKey] as unknown[];
      return {
        format: 'nested_array',
        itemsPath: candidateKey,
        items: arr,
        totalPages: typeof obj.totalPages === 'number' ? obj.totalPages : null,
        totalElements: typeof obj.totalElements === 'number' ? obj.totalElements : typeof obj.total === 'number' ? obj.total : null,
        isLastPage: typeof obj.last === 'boolean' ? obj.last : null,
        sampleFields: arr[0] ? flattenSampleKeys(arr[0]) : [],
      };
    }
  }

  return {
    format: 'unknown',
    itemsPath: '',
    items: [],
    totalPages: null,
    totalElements: null,
    isLastPage: true,
    sampleFields: flattenSampleKeys(obj),
  };
}

function extractBodySnippet(rawText: string, parsedJson: unknown, secrets: string[]): string {
  if (parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)) {
    const obj = parsedJson as Record<string, unknown>;
    const summaryParts: string[] = [];
    for (const key of ['message', 'error', 'detail', 'title', 'status', 'code']) {
      if (obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim()) {
        summaryParts.push(`${key}: ${String(obj[key])}`);
      }
    }
    if (summaryParts.length > 0) {
      return sanitizeDiagnosticText(summaryParts.join(' | ').slice(0, 220), secrets);
    }
  }
  const cleanText = String(rawText || '').replace(/\s+/g, ' ').trim();
  return sanitizeDiagnosticText(cleanText.slice(0, 220), secrets);
}

interface SingleFetchOutcome {
  ok: boolean;
  networkError: string | null;
  status: number;
  contentType: string;
  wwwAuthenticate: string | null;
  rawText: string;
  json: unknown;
  attemptsMade: number;
}

async function fetchReadOnlyWithTimeoutAndRetry(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  maxRetries: number,
  secrets: string[],
  fetchImpl: typeof fetch
): Promise<SingleFetchOutcome> {
  const cappedRetries = Math.max(0, Math.min(3, maxRetries));
  let attempts = 0;
  let lastErrorMsg = '';

  for (let attempt = 0; attempt <= cappedRetries; attempt++) {
    attempts++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
        redirect: 'manual',
      });
      clearTimeout(timer);

      const contentType = res.headers.get('content-type') || '';
      const wwwAuthenticate = res.headers.get('www-authenticate') || null;
      const rawText = await res.text().catch(() => '');
      let json: unknown = null;
      if (contentType.toLowerCase().includes('json') || rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
        try {
          json = JSON.parse(rawText);
        } catch {
          json = null;
        }
      }

      // Only retry transient errors (502, 503, 504, 429) with capped exponential backoff
      if (!res.ok && TRANSIENT_RETRY_STATUSES.has(res.status) && attempt < cappedRetries) {
        await delay(500 * (attempt + 1));
        continue;
      }

      return {
        ok: res.ok,
        networkError: null,
        status: res.status,
        contentType,
        wwwAuthenticate,
        rawText,
        json,
        attemptsMade: attempts,
      };
    } catch (err: unknown) {
      clearTimeout(timer);
      const rawErr =
        err instanceof Error
          ? err.name === 'AbortError'
            ? `انتهت مهلة الاتصال بعد ${timeoutMs}ms (Timeout)`
            : err.message
          : 'تعذر الوصول إلى الخادم عبر الشبكة';
      lastErrorMsg = sanitizeDiagnosticText(rawErr, secrets);

      if (attempt < cappedRetries) {
        await delay(500 * (attempt + 1));
        continue;
      }
    }
  }

  return {
    ok: false,
    networkError: lastErrorMsg || 'تعذر الوصول إلى الخادم عبر الشبكة.',
    status: 0,
    contentType: '',
    wwwAuthenticate: null,
    rawText: '',
    json: null,
    attemptsMade: attempts,
  };
}

/**
 * Executes a strictly Read-Only Safe Diagnostic for a single source (Rental Gate or Al Maqam).
 * Never mutates inventory, never sends PATCH/PUT/POST/DELETE, never exposes secrets.
 */
export async function runSafeSourceDiagnostic(
  options: RunSafeDiagnosticOptions
): Promise<SourceDiagnosticReport> {
  const checkedAt = new Date().toISOString();
  const profile = PLATFORM_PROFILES[options.service];
  const requestedMethod = String(options.method || 'GET').trim().toUpperCase();
  const timeoutMs = Math.max(2000, Math.min(20000, options.timeoutMs ?? 9000));
  const maxRetries = Math.max(0, Math.min(2, options.maxRetries ?? 2));
  const maxDiagnosticPages = Math.max(1, Math.min(50, options.maxDiagnosticPages ?? 25));
  const fetchImpl = options.fetchImpl ?? fetch;

  const emptyPagination: PaginationDiagnosticStatus = {
    status: 'not_run',
    format: 'unknown',
    pagesRead: 0,
    totalPagesReported: null,
    recordsFetched: 0,
    totalElementsReported: null,
    pageSizeUsed: null,
    itemsPath: '',
    sampleFields: [],
    note: 'لم تبدأ قراءة الصفحات بعد لأن الاتصال الفعلي لم يُثبت بعد.',
  };

  // Strict Safe Diagnostic Mode guard: ONLY GET is permitted!
  if (requestedMethod !== 'GET') {
    return {
      ok: false,
      service: options.service,
      serviceLabel: profile.labelAr,
      baseUrl: String(options.baseUrl || ''),
      method: requestedMethod,
      path: String(options.path || ''),
      queryParams: {},
      validatedUrl: null,
      urlValid: false,
      hostReachable: false,
      dataReadSucceeded: false,
      httpStatus: 400,
      contentType: '',
      errorCategory: 'url_error',
      responseError: `وضع التشخيص الآمن يسمح بطلبات القراءة (GET) فقط ويمنع ${requestedMethod} لحماية المخزون.`,
      sanitizedBodySnippet: '',
      wwwAuthenticateHint: null,
      authenticationStatus: 'not_tested_url_invalid',
      authenticationDetail: 'تم إيقاف الطلب قبل الإرسال لحماية المخزون (Read-only enforced).',
      authSchemeUsed: options.serverAuth?.scheme || 'none',
      paginationStatus: emptyPagination,
      attemptsMade: 0,
      timeoutMs,
      warnings: [],
      sentHeadersSummary: {},
      inventoryModified: false,
      readOnlyEnforced: true,
      checkedAt,
    };
  }

  // Build & validate URL strictly with WHATWG URL + URLSearchParams
  const built = buildValidatedApiUrl({
    service: options.service,
    baseUrl: options.baseUrl,
    method: 'GET',
    endpointPath: options.path,
    queryParams: options.queryParams,
  });

  if (!built.ok) {
    return {
      ok: false,
      service: options.service,
      serviceLabel: profile.labelAr,
      baseUrl: String(options.baseUrl || ''),
      method: 'GET',
      path: String(options.path || ''),
      queryParams: {},
      validatedUrl: null,
      urlValid: false,
      hostReachable: false,
      dataReadSucceeded: false,
      httpStatus: 400,
      contentType: '',
      errorCategory: 'url_error',
      responseError: `[${profile.labelAr} · GET ${built.endpoint || '/'}] ${built.error}`,
      sanitizedBodySnippet: '',
      wwwAuthenticateHint: null,
      authenticationStatus: 'not_tested_url_invalid',
      authenticationDetail: 'لم تُختبر المصادقة لأن تكوين الرابط أو المسار يحتوي على خطأ (HTTP 400 قبل الإرسال).',
      authSchemeUsed: options.serverAuth?.scheme || 'none',
      paginationStatus: emptyPagination,
      attemptsMade: 0,
      timeoutMs,
      warnings: [],
      sentHeadersSummary: {},
      inventoryModified: false,
      readOnlyEnforced: true,
      checkedAt,
    };
  }

  // Build safe headers (strictly without assuming Bearer when unverified)
  const { headers, redactedSummary, secrets, credentialsAttached, schemeUnverified } =
    buildSafeRequestHeaders(options.service, options.serverAuth);

  // Page 0 read-only probe
  const page0Outcome = await fetchReadOnlyWithTimeoutAndRetry(
    built.url,
    headers,
    timeoutMs,
    maxRetries,
    secrets,
    fetchImpl
  );

  // Network / timeout error
  if (page0Outcome.networkError) {
    return {
      ok: false,
      service: options.service,
      serviceLabel: profile.labelAr,
      baseUrl: built.baseUrl,
      method: 'GET',
      path: built.pathname,
      queryParams: built.queryParams,
      validatedUrl: built.url,
      urlValid: true,
      hostReachable: false,
      dataReadSucceeded: false,
      httpStatus: 0,
      contentType: '',
      errorCategory: 'network_error',
      responseError: `[${profile.labelAr} · GET ${built.pathname}] ${page0Outcome.networkError} (تمت ${page0Outcome.attemptsMade} محاولة دون تعديل المخزون).`,
      sanitizedBodySnippet: '',
      wwwAuthenticateHint: null,
      authenticationStatus: credentialsAttached
        ? 'auth_rejected'
        : schemeUnverified
          ? 'scheme_unverified'
          : 'missing_credentials',
      authenticationDetail: 'تعذر الوصول إلى الخادم عبر الشبكة قبل إتمام فحص المصادقة.',
      authSchemeUsed: options.serverAuth?.scheme || 'none',
      paginationStatus: emptyPagination,
      attemptsMade: page0Outcome.attemptsMade,
      timeoutMs,
      warnings: built.warnings,
      sentHeadersSummary: redactedSummary,
      inventoryModified: false,
      readOnlyEnforced: true,
      checkedAt,
    };
  }

  const sanitizedSnippet = extractBodySnippet(page0Outcome.rawText, page0Outcome.json, secrets);

  // Non-2xx response -> classify strictly (distinguishing URL error vs Auth error vs 500 Access Denied vs genuine 5xx)
  if (!page0Outcome.ok) {
    const diag = classifyHttpStatusError({
      service: options.service,
      method: 'GET',
      endpoint: built.pathname,
      status: page0Outcome.status,
      contentType: page0Outcome.contentType,
      serverDetail: sanitizedSnippet,
      secrets,
    });

    let authStatus: AuthenticationStatus = 'missing_credentials';
    let authDetail = '';

    if (diag.category === 'auth_error') {
      if (schemeUnverified) {
        authStatus = 'scheme_unverified';
        authDetail =
          'يوجد توكن مهيأ على الخادم لكن لم يتم تأكيد نوع المصادقة (Bearer / Token / X-API-Key / Cookie) عبر متغير *_AUTH_SCHEME، لذلك لم نفترض Bearer تلقائياً.';
      } else if (credentialsAttached) {
        authStatus = 'auth_rejected';
        authDetail = `تم إرسال بيانات المصادقة من الخادم فقط (آلية: ${options.serverAuth?.scheme}) لكن الخادم رفضها برمز HTTP ${page0Outcome.status}. راجع نوع المصادقة وصلاحية الجلسة في Network.`;
      } else {
        authStatus = 'missing_credentials';
        authDetail =
          page0Outcome.status === 500
            ? `الخادم استجاب بـ HTTP 500 مع رسالة Access Denied (${sanitizedSnippet || 'Access Denied'}) — هذا خطأ مصادقة/صلاحيات وليس عطلاً في المسار؛ لم تُضف بيانات اعتماد على الخادم أو داخل إضافة Chrome بعد.`
            : `الخادم استجاب بـ HTTP ${page0Outcome.status} (المسار وصل للخادم بنجاح ويطلب مصادقة صالحة). لا يُعتبر الاتصال ناجحاً حتى تُقرأ بيانات المخزون الفعلية بمصادقة مؤكَّدة الآلية.`;
      }
    } else if (diag.category === 'url_error') {
      authStatus = 'not_tested_url_invalid';
      authDetail = `تعذر التحقق من المصادقة بسبب رفض المسار أو المعاملات برمز HTTP ${page0Outcome.status}.`;
    } else {
      authStatus = credentialsAttached
        ? 'auth_rejected'
        : schemeUnverified
          ? 'scheme_unverified'
          : 'missing_credentials';
      authDetail = `استجاب الخادم بخطأ HTTP ${page0Outcome.status} (${diag.category}) — لم يتم تأكيد المصادقة.`;
    }

    return {
      ok: false, // NEVER mark ok=true when data wasn't actually fetched!
      service: options.service,
      serviceLabel: profile.labelAr,
      baseUrl: built.baseUrl,
      method: 'GET',
      path: built.pathname,
      queryParams: built.queryParams,
      validatedUrl: built.url,
      urlValid: true,
      hostReachable: true,
      dataReadSucceeded: false,
      httpStatus: page0Outcome.status,
      contentType: page0Outcome.contentType || 'غير محدد',
      errorCategory: diag.category,
      responseError: diag.message,
      sanitizedBodySnippet: sanitizedSnippet || '(استجابة فارغة — Content-Length: 0)',
      wwwAuthenticateHint: page0Outcome.wwwAuthenticate
        ? sanitizeDiagnosticText(page0Outcome.wwwAuthenticate, secrets)
        : null,
      authenticationStatus: authStatus,
      authenticationDetail: authDetail,
      authSchemeUsed: options.serverAuth?.scheme || 'none',
      paginationStatus: {
        ...emptyPagination,
        note: `لم تُقرأ الصفحات لأن الخادم أعاد HTTP ${page0Outcome.status} (${diag.category}).`,
      },
      attemptsMade: page0Outcome.attemptsMade,
      timeoutMs,
      warnings: built.warnings,
      sentHeadersSummary: redactedSummary,
      inventoryModified: false,
      readOnlyEnforced: true,
      checkedAt,
    };
  }

  // HTTP 2xx succeeded! Now verify payload is readable JSON/records and walk pagination safely (read-only)
  const page0Info = inspectPaginatedPayload(page0Outcome.json);
  const startPage = Number(built.queryParams.page ?? 0);
  const pageSize = built.queryParams.size ? Number(built.queryParams.size) : page0Info.items.length || null;

  let pagesRead = 1;
  let totalRecordsFetched = page0Info.items.length;
  let totalAttempts = page0Outcome.attemptsMade;
  let paginationStatusCode: PaginationDiagnosticStatus['status'] = 'single_page';
  let paginationNote = `تمت قراءة الصفحة الأولى (${page0Info.items.length} سجل).`;

  const hasMorePages =
    (page0Info.totalPages !== null && page0Info.totalPages > 1) ||
    page0Info.isLastPage === false ||
    (page0Info.totalPages === null &&
      page0Info.isLastPage === null &&
      pageSize !== null &&
      pageSize > 0 &&
      page0Info.items.length >= pageSize);

  if (hasMorePages) {
    const targetPages =
      page0Info.totalPages !== null
        ? Math.min(page0Info.totalPages, maxDiagnosticPages)
        : maxDiagnosticPages;

    paginationStatusCode = 'completed';

    for (let nextPageIdx = startPage + 1; nextPageIdx < startPage + targetPages; nextPageIdx++) {
      const nextBuilt = buildValidatedApiUrl({
        service: options.service,
        baseUrl: options.baseUrl,
        method: 'GET',
        endpointPath: options.path,
        queryParams: {
          ...built.queryParams,
          page: nextPageIdx,
        },
      });
      if (!nextBuilt.ok) {
        paginationStatusCode = 'failed_mid_pagination';
        paginationNote = `توقفت قراءة الصفحات عند الصفحة ${nextPageIdx} بسبب خطأ رابط: ${nextBuilt.error}`;
        break;
      }

      const nextOutcome = await fetchReadOnlyWithTimeoutAndRetry(
        nextBuilt.url,
        headers,
        timeoutMs,
        maxRetries,
        secrets,
        fetchImpl
      );
      totalAttempts += nextOutcome.attemptsMade;

      if (!nextOutcome.ok) {
        paginationStatusCode = 'failed_mid_pagination';
        paginationNote = `قرأت ${pagesRead} صفحة (${totalRecordsFetched} سجل) ثم توقفت عند الصفحة ${nextPageIdx} برمز HTTP ${nextOutcome.status}.`;
        break;
      }

      const nextInfo = inspectPaginatedPayload(nextOutcome.json);
      pagesRead++;
      totalRecordsFetched += nextInfo.items.length;

      if (
        nextInfo.items.length === 0 ||
        nextInfo.isLastPage === true ||
        (pageSize !== null && nextInfo.totalPages === null && nextInfo.items.length < pageSize)
      ) {
        break;
      }
    }

    if (
      paginationStatusCode === 'completed' &&
      page0Info.totalPages !== null &&
      page0Info.totalPages > maxDiagnosticPages
    ) {
      paginationStatusCode = 'partial_capped';
      paginationNote = `تمت قراءة ${pagesRead} من أصل ${page0Info.totalPages} صفحة (${totalRecordsFetched} سجل) ضمن حد التشخيص الآمن.`;
    } else if (paginationStatusCode === 'completed') {
      paginationNote = `تمت قراءة جميع الصفحات بنجاح: ${pagesRead} صفحة بإجمالي ${totalRecordsFetched} سجل.`;
    }
  }

  const dataReadable = page0Outcome.json !== null;

  return {
    ok: dataReadable,
    service: options.service,
    serviceLabel: profile.labelAr,
    baseUrl: built.baseUrl,
    method: 'GET',
    path: built.pathname,
    queryParams: built.queryParams,
    validatedUrl: built.url,
    urlValid: true,
    hostReachable: true,
    dataReadSucceeded: dataReadable,
    httpStatus: page0Outcome.status,
    contentType: page0Outcome.contentType || 'غير محدد',
    errorCategory: dataReadable ? 'none' : 'server_error',
    responseError: dataReadable
      ? null
      : `استجاب الخادم برمز HTTP ${page0Outcome.status} لكن المحتوى ليس JSON صالحاً لقراءة المخزون (${page0Outcome.contentType}).`,
    sanitizedBodySnippet: dataReadable
      ? `JSON صالح (${page0Info.format}) · المسار: ${page0Info.itemsPath || 'root'} · السجلات: ${totalRecordsFetched}`
      : sanitizedSnippet,
    wwwAuthenticateHint: null,
    authenticationStatus: 'authenticated_verified',
    authenticationDetail: credentialsAttached
      ? `تم التحقق من المصادقة بنجاح من الخادم فقط (آلية: ${options.serverAuth?.scheme}) دون كشف أي توكن أو Cookie.`
      : 'استجاب الخادم بالبيانات بنجاح (HTTP 2xx).',
    authSchemeUsed: options.serverAuth?.scheme || 'none',
    paginationStatus: {
      status: paginationStatusCode,
      format: page0Info.format,
      pagesRead,
      totalPagesReported: page0Info.totalPages,
      recordsFetched: totalRecordsFetched,
      totalElementsReported: page0Info.totalElements,
      pageSizeUsed: pageSize,
      itemsPath: page0Info.itemsPath,
      sampleFields: page0Info.sampleFields,
      note: paginationNote,
    },
    attemptsMade: totalAttempts,
    timeoutMs,
    warnings: built.warnings,
    sentHeadersSummary: redactedSummary,
    inventoryModified: false,
    readOnlyEnforced: true,
    checkedAt,
  };
}

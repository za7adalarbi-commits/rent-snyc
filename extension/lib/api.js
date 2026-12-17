// Maqam – Rental Gate Inventory Sync | HTTPS API Clients, Read-Only Diagnostics & Pagination (MV3)
// Security: Tokens and Cookies are never logged, never hardcoded, never assumed to be Bearer without confirmation,
// and only sent over HTTPS to per-service allowed hosts.

import {
  PLATFORM_PROFILES,
  buildValidatedApiUrl,
  classifyHttpStatusError,
  sanitizeDiagnosticText,
} from './urlBuilder.js';

const TRANSIENT_RETRY_STATUSES = new Set([429, 502, 503, 504]);

export function maskToken(token) {
  const clean = String(token || '').trim();
  if (!clean) return 'غير مُدخل';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
}

export function sanitizeText(message, secrets = []) {
  return sanitizeDiagnosticText(message, secrets);
}

export function assertAllowedHttpsUrl(rawUrl, service = null) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('صيغة الرابط (URL) غير صالحة.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('مرفوض لأسباب أمنية: يجب استخدام HTTPS فقط.');
  }
  const host = parsed.hostname.toLowerCase();
  if (service && PLATFORM_PROFILES[service]) {
    if (!PLATFORM_PROFILES[service].allowedHosts.has(host)) {
      throw new Error(`النطاق (${host}) غير مصرح به لخدمة ${PLATFORM_PROFILES[service].labelAr}.`);
    }
  } else {
    const allowedAll = new Set([
      ...PLATFORM_PROFILES.maqam.allowedHosts,
      ...PLATFORM_PROFILES.rentalgate.allowedHosts,
    ]);
    if (!allowedAll.has(host)) {
      throw new Error(`النطاق (${host}) غير مدرج ضمن نطاقات المقام وRental Gate المصرح بها.`);
    }
  }
  if (parsed.pathname.includes('//') || /(?:^|\/)(?:undefined|null)(?:\/|$)/i.test(parsed.pathname)) {
    throw new Error(`مسار غير صالح في رابط الطلب (${parsed.pathname}).`);
  }
  return parsed.toString();
}

/**
 * Builds request headers without assuming API Token is a Bearer Token unless explicitly confirmed.
 */
export function buildAuthHeaders(conn, service = 'maqam') {
  const headers = {
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
  };
  const scheme = String(conn?.authScheme || 'unverified').toLowerCase();
  const token = String(conn?.token || '').trim();

  if (scheme === 'cookie-session') {
    return { headers, credentialsMode: 'include', schemeVerified: true, credentialsAttached: true };
  }

  if (!token || scheme === 'none') {
    return { headers, credentialsMode: 'omit', schemeVerified: scheme === 'none', credentialsAttached: false };
  }

  if (scheme === 'unverified') {
    // Do NOT assume Bearer before confirming actual authentication mechanism!
    return { headers, credentialsMode: 'omit', schemeVerified: false, credentialsAttached: false };
  }

  switch (scheme) {
    case 'bearer':
      headers['Authorization'] = `Bearer ${token}`;
      break;
    case 'token':
      headers['Authorization'] = `Token ${token}`;
      break;
    case 'raw-authorization':
      headers['Authorization'] = token;
      break;
    case 'x-api-key':
      headers['X-API-Key'] = token;
      break;
    case 'custom':
      headers[conn?.customHeaderName || 'X-Auth-Token'] = token;
      break;
    default:
      return { headers, credentialsMode: 'omit', schemeVerified: false, credentialsAttached: false };
  }
  return { headers, credentialsMode: 'omit', schemeVerified: true, credentialsAttached: true };
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function extractSafeErrorSnippet(data) {
  if (!data) return '';
  if (typeof data === 'string') return data.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (typeof data === 'object') {
    const parts = [];
    for (const key of ['message', 'error', 'detail', 'title', 'status', 'code']) {
      if (data[key] !== undefined && data[key] !== null && String(data[key]).trim()) {
        parts.push(`${key}: ${String(data[key])}`);
      }
    }
    if (parts.length > 0) return parts.join(' | ').slice(0, 200);
  }
  return '';
}

/**
 * Executes a validated HTTPS fetch with Timeout + capped retries ONLY for transient errors (502, 503, 504, 429, network).
 * Distinguishes URL errors vs Auth errors (including HTTP 500 Access Denied) vs Server errors.
 * Never logs Tokens or Cookies.
 */
export async function fetchHttpsWithRetry(
  url,
  options = {},
  maxRetries = 2,
  context = { service: 'maqam', secrets: [], timeoutMs: 10000 }
) {
  const service = context?.service || 'maqam';
  const secrets = context?.secrets || [];
  const timeoutMs = Math.max(2000, Math.min(20000, context?.timeoutMs || 10000));
  const cappedRetries = Math.max(0, Math.min(2, maxRetries));
  const method = String(options.method || 'GET').toUpperCase();

  let safeUrl;
  let endpointForLog = '/';
  try {
    safeUrl = assertAllowedHttpsUrl(url, service);
    const parsed = new URL(safeUrl);
    endpointForLog = parsed.pathname;
  } catch (err) {
    return {
      ok: false,
      status: 400,
      contentType: '',
      category: 'url_error',
      service,
      method,
      endpoint: endpointForLog,
      authExpired: false,
      attemptsMade: 0,
      sanitizedBodySnippet: '',
      error: `[${service === 'maqam' ? 'نظام المقام' : 'Rental Gate'} · ${method} ${endpointForLog}] ${err?.message || 'رابط غير صالح'}`,
      data: null,
    };
  }

  let lastErr = null;
  let attemptsMade = 0;

  for (let attempt = 0; attempt <= cappedRetries; attempt++) {
    attemptsMade++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(safeUrl, { ...options, method, signal: controller.signal });
      clearTimeout(timer);

      const contentType = response.headers.get('content-type') || '';
      const rawText = await response.text().catch(() => '');
      let data = null;
      if (contentType.toLowerCase().includes('json') || rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = rawText;
        }
      } else {
        data = rawText;
      }

      if (response.ok) {
        return {
          ok: true,
          status: response.status,
          contentType,
          category: 'none',
          service,
          method,
          endpoint: endpointForLog,
          authExpired: false,
          attemptsMade,
          sanitizedBodySnippet: '',
          error: null,
          data,
        };
      }

      const bodySnippet = sanitizeDiagnosticText(extractSafeErrorSnippet(data), secrets);
      const diag = classifyHttpStatusError({
        service,
        method,
        endpoint: endpointForLog,
        status: response.status,
        contentType,
        serverDetail: bodySnippet,
        secrets,
      });

      // Strictly retry ONLY transient errors (502, 503, 504, 429) — NEVER 400/401/403/404/500 Access Denied
      if (TRANSIENT_RETRY_STATUSES.has(response.status) && attempt < cappedRetries) {
        await delay(600 * (attempt + 1));
        continue;
      }

      return {
        ok: false,
        status: response.status,
        contentType,
        category: diag.category,
        service,
        method,
        endpoint: endpointForLog,
        authExpired: diag.authExpired,
        attemptsMade,
        sanitizedBodySnippet: bodySnippet || '(استجابة فارغة)',
        error: diag.message,
        data: null,
      };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < cappedRetries) {
        await delay(600 * (attempt + 1));
        continue;
      }
    }
  }

  const rawNetErr =
    lastErr?.name === 'AbortError'
      ? `انتهت مهلة الاتصال بعد ${timeoutMs}ms (Timeout)`
      : lastErr?.message || 'خطأ غير متوقع في الشبكة';
  const safeNetMsg = sanitizeDiagnosticText(rawNetErr, secrets);

  return {
    ok: false,
    status: 0,
    contentType: '',
    category: 'network_error',
    service,
    method,
    endpoint: endpointForLog,
    authExpired: false,
    attemptsMade,
    sanitizedBodySnippet: '',
    error: `[${service === 'maqam' ? 'نظام المقام' : 'Rental Gate'} · ${method} ${endpointForLog}] فشل الاتصال بالخادم بعد ${attemptsMade} محاولة: ${safeNetMsg} (لم يتم تعديل أي بيانات مخزون).`,
    data: null,
  };
}

export function getByPath(obj, path) {
  if (!path || path === '$') return obj;
  let cur = obj;
  for (const part of String(path).split('.').filter(Boolean)) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

export function flattenKeys(obj, prefix = '', depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 3) return [];
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    if (/token|cookie|password|secret|authorization/i.test(k)) continue;
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, full, depth + 1));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

export function inspectPayload(payload) {
  if (Array.isArray(payload)) {
    const first = payload[0] && typeof payload[0] === 'object' ? payload[0] : null;
    return {
      itemsPath: '$',
      sampleKeys: first ? flattenKeys(first) : [],
      count: payload.length,
      totalPagesPath: null,
      totalPages: 1,
      totalElements: payload.length,
      isLastPage: true,
      sampleItem: first,
    };
  }
  if (!payload || typeof payload !== 'object') {
    return {
      itemsPath: '',
      sampleKeys: [],
      count: 0,
      totalPagesPath: null,
      totalPages: null,
      totalElements: null,
      isLastPage: true,
      sampleItem: null,
    };
  }
  const queue = [{ node: payload, path: '' }];
  let foundPath = '';
  let foundArr = [];
  while (queue.length > 0) {
    const { node, path } = queue.shift();
    for (const [k, v] of Object.entries(node)) {
      const next = path ? `${path}.${k}` : k;
      if (Array.isArray(v) && (v.length === 0 || typeof v[0] === 'object')) {
        if (v.length > foundArr.length || !foundPath) {
          foundPath = next;
          foundArr = v;
        }
      } else if (v && typeof v === 'object' && !Array.isArray(v) && next.split('.').length < 3) {
        queue.push({ node: v, path: next });
      }
    }
  }
  const rootKeys = flattenKeys(payload);
  const totalPagesPath = rootKeys.find((k) => /(total_?pages|last_?page|page_?count)$/i.test(k)) || null;
  const totalElementsPath = rootKeys.find((k) => /(total_?elements|total_?count|^total$)$/i.test(k)) || null;
  const totalPages = totalPagesPath ? Number(getByPath(payload, totalPagesPath)) : null;
  const totalElements = totalElementsPath ? Number(getByPath(payload, totalElementsPath)) : null;
  const isLastPage = typeof payload.last === 'boolean' ? payload.last : null;
  const first = foundArr[0] && typeof foundArr[0] === 'object' ? foundArr[0] : null;
  return {
    itemsPath: foundPath,
    sampleKeys: first ? flattenKeys(first) : [],
    count: foundArr.length,
    totalPagesPath,
    totalPages: totalPages !== null && !Number.isNaN(totalPages) ? totalPages : null,
    totalElements: totalElements !== null && !Number.isNaN(totalElements) ? totalElements : null,
    isLastPage,
    sampleItem: first,
  };
}

export function extractRecords(payload, fields) {
  const arr = getByPath(payload, fields.itemsPath);
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const carId = String(getByPath(item, fields.carIdField) ?? '').trim();
    const carName = String(getByPath(item, fields.carNameField) ?? '').trim();
    const branchId = String(getByPath(item, fields.branchIdField) ?? '').trim();
    const branchName = String(getByPath(item, fields.branchNameField) ?? '').trim();
    const availableCount = Number(getByPath(item, fields.countField));
    if (!carId || !carName || !branchId || !branchName || Number.isNaN(availableCount)) continue;
    const rawYear = fields.modelYearField ? getByPath(item, fields.modelYearField) : null;
    const rawCat = fields.categoryField ? getByPath(item, fields.categoryField) : null;
    out.push({
      branchId,
      branchName,
      carId,
      carName,
      modelYear: rawYear != null ? String(rawYear).trim() : null,
      category: rawCat != null ? String(rawCat).trim() : null,
      availableCount: Math.max(0, Math.floor(availableCount)),
    });
  }
  return out;
}

/**
 * Safe Read-Only Diagnostic Test for Al Maqam (GET /cars/admin-filter/availability-count?page=0&size=50).
 * Never mutates inventory, never assumes Bearer if authScheme is unverified, walks pagination when 2xx succeeds.
 */
export async function testMaqamConnection(maqamConn) {
  const authBuilt = buildAuthHeaders(maqamConn, 'maqam');
  if (!authBuilt.schemeVerified) {
    return {
      ok: false,
      status: 0,
      service: 'maqam',
      method: 'GET',
      endpoint: maqamConn?.endpointPath || '/cars/admin-filter/availability-count',
      category: 'auth_error',
      authExpired: false,
      error:
        '[نظام المقام · GET] لم يتم تأكيد آلية المصادقة الفعلية بعد (لا نفترض Bearer تلقائياً). اختر الآلية المؤكدة من Network (Bearer / Token / X-API-Key / جلسة المتصفح Cookie) ثم أعد الاختبار.',
      data: null,
      schema: null,
      validatedUrl: null,
      pagesRead: 0,
      recordsFetched: 0,
      inventoryModified: false,
    };
  }

  if (maqamConn?.authScheme !== 'cookie-session' && (!maqamConn?.token || !String(maqamConn.token).trim())) {
    return {
      ok: false,
      status: 0,
      service: 'maqam',
      method: 'GET',
      endpoint: maqamConn?.endpointPath || '/cars/admin-filter/availability-count',
      category: 'auth_error',
      authExpired: false,
      error: '[نظام المقام · GET] يرجى إدخال توكن المقام وحفظه محلياً (أو اختيار جلسة المتصفح Cookie) قبل اختبار الاتصال.',
      data: null,
      schema: null,
      validatedUrl: null,
      pagesRead: 0,
      recordsFetched: 0,
      inventoryModified: false,
    };
  }

  const built = buildValidatedApiUrl({
    service: 'maqam',
    baseUrl: maqamConn.baseUrl || PLATFORM_PROFILES.maqam.defaultBaseUrl,
    method: 'GET',
    endpointPath: maqamConn.endpointPath || PLATFORM_PROFILES.maqam.defaultReadPath,
    queryParams: { page: 0, size: 50 },
  });

  if (!built.ok) {
    return {
      ok: false,
      status: 400,
      service: 'maqam',
      method: 'GET',
      endpoint: built.endpoint,
      category: 'url_error',
      authExpired: false,
      error: `[نظام المقام · GET ${built.endpoint || '/'}] ${built.error}`,
      data: null,
      schema: null,
      validatedUrl: null,
      pagesRead: 0,
      recordsFetched: 0,
      inventoryModified: false,
    };
  }

  const res = await fetchHttpsWithRetry(
    built.url,
    { method: 'GET', headers: authBuilt.headers, credentials: authBuilt.credentialsMode },
    2,
    { service: 'maqam', secrets: [maqamConn.token], timeoutMs: 10000 }
  );

  const schema = res.ok ? inspectPayload(res.data) : null;
  let pagesRead = res.ok ? 1 : 0;
  let recordsFetched = schema?.count || 0;

  // Read remaining pages in read-only diagnostic mode when page 0 succeeded
  if (res.ok && schema && (schema.totalPages > 1 || schema.isLastPage === false || (schema.totalPages === null && schema.count >= 50))) {
    const cap = Math.min(schema.totalPages || 25, 25);
    for (let p = 1; p < cap; p++) {
      const nextUrl = buildValidatedApiUrl({
        service: 'maqam',
        baseUrl: maqamConn.baseUrl || PLATFORM_PROFILES.maqam.defaultBaseUrl,
        method: 'GET',
        endpointPath: maqamConn.endpointPath || PLATFORM_PROFILES.maqam.defaultReadPath,
        queryParams: { page: p, size: 50 },
      });
      if (!nextUrl.ok) break;
      const nextRes = await fetchHttpsWithRetry(
        nextUrl.url,
        { method: 'GET', headers: authBuilt.headers, credentials: authBuilt.credentialsMode },
        2,
        { service: 'maqam', secrets: [maqamConn.token], timeoutMs: 10000 }
      );
      if (!nextRes.ok) break;
      const nextSchema = inspectPayload(nextRes.data);
      pagesRead++;
      recordsFetched += nextSchema.count;
      if (nextSchema.count === 0 || nextSchema.isLastPage === true || (nextSchema.totalPages === null && nextSchema.count < 50)) {
        break;
      }
      await delay(250);
    }
  }

  return {
    ...res,
    validatedUrl: built.url,
    warnings: built.warnings,
    schema,
    pagesRead,
    recordsFetched,
    inventoryModified: false,
  };
}

/**
 * Safe Read-Only Diagnostic Test for Rental Gate (GET /cars/search?page=0&size=20).
 * Strictly separates Method from Path, never mutates inventory, never assumes Bearer, walks all pages on 2xx.
 */
export async function testRentalGateConnection(rgConn, rgEndpoints) {
  const authBuilt = buildAuthHeaders(rgConn, 'rentalgate');
  const readPath = rgEndpoints?.readInventoryPath || PLATFORM_PROFILES.rentalgate.defaultReadPath;
  const pageSize = Number(rgEndpoints?.readPageSize) || 20;

  if (!authBuilt.schemeVerified) {
    return {
      ok: false,
      status: 0,
      service: 'rentalgate',
      method: 'GET',
      endpoint: readPath,
      category: 'auth_error',
      authExpired: false,
      error:
        '[Rental Gate · GET] لم يتم تأكيد آلية المصادقة الفعلية بعد (لا نفترض Bearer تلقائياً). اختر الآلية المؤكدة من Network (Bearer / Token / X-API-Key / جلسة المتصفح Cookie) ثم أعد الاختبار.',
      data: null,
      schema: null,
      validatedUrl: null,
      pagesRead: 0,
      recordsFetched: 0,
      inventoryModified: false,
    };
  }

  if (rgConn?.authScheme !== 'cookie-session' && (!rgConn?.token || !String(rgConn.token).trim())) {
    return {
      ok: false,
      status: 0,
      service: 'rentalgate',
      method: 'GET',
      endpoint: readPath,
      category: 'auth_error',
      authExpired: false,
      error: '[Rental Gate · GET] يرجى إدخال توكن Rental Gate وحفظه محلياً (أو اختيار جلسة المتصفح Cookie) قبل اختبار الاتصال.',
      data: null,
      schema: null,
      validatedUrl: null,
      pagesRead: 0,
      recordsFetched: 0,
      inventoryModified: false,
    };
  }

  const built = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: rgConn.baseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl,
    method: 'GET',
    endpointPath: readPath,
    queryParams: { page: 0, size: pageSize },
  });

  if (!built.ok) {
    return {
      ok: false,
      status: 400,
      service: 'rentalgate',
      method: 'GET',
      endpoint: built.endpoint,
      category: 'url_error',
      authExpired: false,
      error: `[Rental Gate · GET ${built.endpoint || '/'}] ${built.error}`,
      data: null,
      schema: null,
      validatedUrl: null,
      pagesRead: 0,
      recordsFetched: 0,
      inventoryModified: false,
    };
  }

  const res = await fetchHttpsWithRetry(
    built.url,
    { method: 'GET', headers: authBuilt.headers, credentials: authBuilt.credentialsMode },
    2,
    { service: 'rentalgate', secrets: [rgConn.token], timeoutMs: 10000 }
  );

  const schema = res.ok ? inspectPayload(res.data) : null;
  let pagesRead = res.ok ? 1 : 0;
  let recordsFetched = schema?.count || 0;

  if (res.ok && schema && (schema.totalPages > 1 || schema.isLastPage === false || (schema.totalPages === null && schema.count >= pageSize))) {
    const cap = Math.min(schema.totalPages || 25, 25);
    for (let p = 1; p < cap; p++) {
      const nextUrl = buildValidatedApiUrl({
        service: 'rentalgate',
        baseUrl: rgConn.baseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl,
        method: 'GET',
        endpointPath: readPath,
        queryParams: { page: p, size: pageSize },
      });
      if (!nextUrl.ok) break;
      const nextRes = await fetchHttpsWithRetry(
        nextUrl.url,
        { method: 'GET', headers: authBuilt.headers, credentials: authBuilt.credentialsMode },
        2,
        { service: 'rentalgate', secrets: [rgConn.token], timeoutMs: 10000 }
      );
      if (!nextRes.ok) break;
      const nextSchema = inspectPayload(nextRes.data);
      pagesRead++;
      recordsFetched += nextSchema.count;
      if (nextSchema.count === 0 || nextSchema.isLastPage === true || (nextSchema.totalPages === null && nextSchema.count < pageSize)) {
        break;
      }
      await delay(250);
    }
  }

  return {
    ...res,
    validatedUrl: built.url,
    warnings: built.warnings,
    schema,
    pagesRead,
    recordsFetched,
    inventoryModified: false,
  };
}

/**
 * Reads ALL pages from Maqam availability-count API (page=0..N, size=50) using strict URL + URLSearchParams.
 */
export async function fetchAllMaqamInventory(maqamConn, maqamFields) {
  if (!maqamFields?.confirmed) {
    return {
      ok: false,
      authExpired: false,
      error: '[نظام المقام · GET] يجب فحص استجابة API المقام وتأكيد أسماء الحقول أولاً قبل القراءة الكاملة.',
      records: [],
      pagesRead: 0,
    };
  }

  const authBuilt = buildAuthHeaders(maqamConn, 'maqam');
  if (!authBuilt.schemeVerified) {
    return {
      ok: false,
      authExpired: true,
      error: '[نظام المقام · GET] آلية المصادقة غير مؤكَّدة بعد (لم نفترض Bearer).',
      records: [],
      pagesRead: 0,
    };
  }

  const allRecords = [];
  let page = 0;
  let totalPages = 1;
  const MAX_PAGES = 200;

  while (page < totalPages && page < MAX_PAGES) {
    const built = buildValidatedApiUrl({
      service: 'maqam',
      baseUrl: maqamConn?.baseUrl || PLATFORM_PROFILES.maqam.defaultBaseUrl,
      method: 'GET',
      endpointPath: maqamConn?.endpointPath || PLATFORM_PROFILES.maqam.defaultReadPath,
      queryParams: { page, size: 50 },
    });

    if (!built.ok) {
      return {
        ok: false,
        authExpired: false,
        error: `[نظام المقام · GET ${built.endpoint || '/'}] ${built.error}`,
        records: [],
        pagesRead: page,
      };
    }

    const res = await fetchHttpsWithRetry(
      built.url,
      { method: 'GET', headers: authBuilt.headers, credentials: authBuilt.credentialsMode },
      2,
      { service: 'maqam', secrets: [maqamConn?.token], timeoutMs: 10000 }
    );
    if (!res.ok) {
      return { ok: false, authExpired: res.authExpired, error: res.error, records: [], pagesRead: page };
    }

    const pageRecords = extractRecords(res.data, {
      itemsPath: maqamFields.itemsPath,
      carIdField: maqamFields.carIdField,
      carNameField: maqamFields.carNameField,
      branchIdField: maqamFields.branchIdField,
      branchNameField: maqamFields.branchNameField,
      countField: maqamFields.availableCountField,
      modelYearField: maqamFields.modelYearField,
      categoryField: maqamFields.categoryField,
    });
    allRecords.push(...pageRecords);

    if (maqamFields.totalPagesPath) {
      const detectedTotal = Number(getByPath(res.data, maqamFields.totalPagesPath));
      if (!Number.isNaN(detectedTotal) && detectedTotal > 0) totalPages = detectedTotal;
    } else if (res.data?.last === true) {
      totalPages = page + 1;
    } else if (pageRecords.length === 50) {
      totalPages = page + 2;
    }

    page++;
    if (page < totalPages) await delay(300);
  }

  return { ok: true, authExpired: false, error: null, records: allRecords, pagesRead: page };
}

/**
 * Reads ALL pages of Rental Gate inventory strictly using validated Method=GET, Path=/cars/search, and Pagination (page=0..N, size=20).
 */
export async function fetchRentalGateInventory(rgConn, rgEndpoints) {
  if (!rgEndpoints?.docsConfirmed || !rgEndpoints?.readInventoryPath) {
    return {
      ok: false,
      authExpired: false,
      error: '[Rental Gate · GET] لم يتم إدخال وتوثيق رابط قراءة المخزون في Rental Gate بعد.',
      records: [],
      pagesRead: 0,
    };
  }

  const authBuilt = buildAuthHeaders(rgConn, 'rentalgate');
  if (!authBuilt.schemeVerified) {
    return {
      ok: false,
      authExpired: true,
      error: '[Rental Gate · GET] آلية المصادقة غير مؤكَّدة بعد (لم نفترض Bearer).',
      records: [],
      pagesRead: 0,
    };
  }

  const pageSize = Number(rgEndpoints.readPageSize) || 20;
  const allRecords = [];
  let page = 0;
  let totalPages = 1;
  const MAX_PAGES = 200;

  while (page < totalPages && page < MAX_PAGES) {
    const built = buildValidatedApiUrl({
      service: 'rentalgate',
      baseUrl: rgConn?.baseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl,
      method: 'GET',
      endpointPath: rgEndpoints.readInventoryPath,
      queryParams: { page, size: pageSize },
    });

    if (!built.ok) {
      return {
        ok: false,
        authExpired: false,
        error: `[Rental Gate · GET ${built.endpoint || '/'}] ${built.error}`,
        records: [],
        pagesRead: page,
      };
    }

    const res = await fetchHttpsWithRetry(
      built.url,
      { method: 'GET', headers: authBuilt.headers, credentials: authBuilt.credentialsMode },
      2,
      { service: 'rentalgate', secrets: [rgConn?.token], timeoutMs: 10000 }
    );
    if (!res.ok) {
      return { ok: false, authExpired: res.authExpired, error: res.error, records: [], pagesRead: page };
    }

    const pageRecords = extractRecords(res.data, {
      itemsPath: rgEndpoints.itemsPath,
      carIdField: rgEndpoints.carIdField,
      carNameField: rgEndpoints.carNameField,
      branchIdField: rgEndpoints.branchIdField,
      branchNameField: rgEndpoints.branchNameField,
      countField: rgEndpoints.quantityField,
      modelYearField: rgEndpoints.modelYearField,
      categoryField: rgEndpoints.categoryField,
    });
    allRecords.push(...pageRecords);

    const schema = inspectPayload(res.data);
    if (schema.totalPages !== null && schema.totalPages > 0) {
      totalPages = schema.totalPages;
    } else if (schema.isLastPage === true) {
      totalPages = page + 1;
    } else if (pageRecords.length >= pageSize) {
      totalPages = page + 2;
    }

    page++;
    if (page < totalPages) await delay(300);
  }

  return { ok: true, authExpired: false, error: null, records: allRecords, pagesRead: page };
}

/**
 * Updates a single car's inventory in Rental Gate ONLY when Safe Diagnostic Mode is disabled,
 * documented endpoint & params pass URL constructor validation, then reads back to verify exact count.
 */
export async function updateRentalGateStockAndVerify(rgConn, rgEndpoints, { rgBranchId, rgCarId, targetCount }) {
  const method = rgEndpoints?.updateMethod || 'PUT';
  if (!rgEndpoints?.docsConfirmed || !rgEndpoints?.updateInventoryPath) {
    return {
      ok: false,
      authExpired: false,
      verified: false,
      error: `[Rental Gate · ${method}] واجهة تعديل المخزون في Rental Gate غير موثقة — تم التخطي للحماية.`,
    };
  }

  const authBuilt = buildAuthHeaders(rgConn, 'rentalgate');
  if (!authBuilt.schemeVerified) {
    return {
      ok: false,
      authExpired: true,
      verified: false,
      error: `[Rental Gate · ${method}] آلية المصادقة غير مؤكَّدة بعد — تم منع التحديث للحماية.`,
    };
  }

  const built = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: rgConn?.baseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl,
    method,
    endpointPath: rgEndpoints.updateInventoryPath,
    pathParams: {
      branchId: rgBranchId,
      carId: rgCarId,
    },
  });

  if (!built.ok) {
    return {
      ok: false,
      authExpired: false,
      verified: false,
      error: `[Rental Gate · ${method} ${built.endpoint || '/'}] ${built.error}`,
    };
  }

  const bodyText = (rgEndpoints.updateBodyTemplate || '{"branchId":"{{branchId}}","carId":"{{carId}}","quantity":{{quantity}}}')
    .replace(/\{\{branchId\}\}/g, String(rgBranchId))
    .replace(/\{\{carId\}\}/g, String(rgCarId))
    .replace(/\{\{quantity\}\}/g, String(targetCount));

  const headers = {
    ...authBuilt.headers,
    'Content-Type': 'application/json',
  };

  const writeRes = await fetchHttpsWithRetry(
    built.url,
    { method, headers, credentials: authBuilt.credentialsMode, body: bodyText },
    2,
    { service: 'rentalgate', secrets: [rgConn?.token], timeoutMs: 10000 }
  );

  if (!writeRes.ok) {
    return { ok: false, authExpired: writeRes.authExpired, verified: false, error: writeRes.error };
  }

  await delay(350);
  const readBack = await fetchRentalGateInventory(rgConn, rgEndpoints);
  if (!readBack.ok) {
    return {
      ok: false,
      authExpired: readBack.authExpired,
      verified: false,
      error: 'تم إرسال التحديث لكن تعذرت إعادة القراءة للتحقق: ' + readBack.error,
    };
  }

  const verifiedRec = readBack.records.find(
    (r) => String(r.branchId) === String(rgBranchId) && String(r.carId) === String(rgCarId)
  );
  if (!verifiedRec || verifiedRec.availableCount !== targetCount) {
    return {
      ok: false,
      authExpired: false,
      verified: false,
      error: `فشل التحقق بعد التحديث: المتوقع ${targetCount} والمقروء فعلياً ${verifiedRec ? verifiedRec.availableCount : 'غير موجود'}`,
    };
  }

  return { ok: true, authExpired: false, verified: true, error: null };
}

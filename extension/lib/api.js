// Maqam – Rental Gate Inventory Sync | HTTPS API Clients, URL Validation & Independent Platform Tests
// Security: Tokens and Cookies are never logged, never hardcoded, and only sent over HTTPS to per-service allowed hosts.

import {
  PLATFORM_PROFILES,
  buildValidatedApiUrl,
  classifyHttpStatusError,
  sanitizeDiagnosticText,
} from './urlBuilder.js';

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

export function buildAuthHeaders(conn) {
  const headers = { Accept: 'application/json' };
  const token = String(conn?.token || '').trim();
  if (!token) return headers;

  switch (conn.authScheme) {
    case 'bearer':
      headers['Authorization'] = `Bearer ${token}`;
      break;
    case 'token':
      headers['Authorization'] = `Token ${token}`;
      break;
    case 'x-api-key':
      headers['X-API-Key'] = token;
      break;
    case 'custom':
      headers[conn.customHeaderName || 'Authorization'] = token;
      break;
    default:
      headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function extractSafeErrorSnippet(data) {
  if (!data) return '';
  if (typeof data === 'string') return data.slice(0, 140);
  if (typeof data === 'object') {
    const candidate = data.message || data.error || data.detail || data.title || '';
    return typeof candidate === 'string' ? candidate.slice(0, 140) : '';
  }
  return '';
}

/**
 * Executes a validated HTTPS fetch with structured 400/401/403/404/429/500 handling.
 * Never logs Tokens or Cookies; always reports service, method, and endpoint path.
 */
export async function fetchHttpsWithRetry(
  url,
  options = {},
  maxRetries = 2,
  context = { service: 'maqam', secrets: [] }
) {
  const service = context?.service || 'maqam';
  const secrets = context?.secrets || [];
  const method = String(options.method || 'GET').toUpperCase();

  let safeUrl;
  let endpointForLog = '/';
  try {
    safeUrl = assertAllowedHttpsUrl(url, service);
    const parsed = new URL(safeUrl);
    endpointForLog = parsed.pathname; // Pathname only — never expose query tokens
  } catch (err) {
    return {
      ok: false,
      status: 400,
      service,
      method,
      endpoint: endpointForLog,
      authExpired: false,
      error: `[${service === 'maqam' ? 'نظام المقام' : 'Rental Gate'} · ${method} ${endpointForLog}] ${err?.message || 'رابط غير صالح'}`,
      data: null,
    };
  }

  let lastErr = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(safeUrl, { ...options, method, signal: controller.signal });
      clearTimeout(timer);

      const contentType = response.headers.get('content-type') || '';
      let data = null;
      try {
        data = contentType.includes('application/json')
          ? await response.json()
          : await response.text();
      } catch {
        data = null;
      }

      if (response.ok) {
        return {
          ok: true,
          status: response.status,
          service,
          method,
          endpoint: endpointForLog,
          authExpired: false,
          error: null,
          data,
        };
      }

      const diag = classifyHttpStatusError({
        service,
        method,
        endpoint: endpointForLog,
        status: response.status,
        serverDetail: extractSafeErrorSnippet(data),
        secrets,
      });

      if (diag.retryable && attempt < maxRetries) {
        await delay(800 * (attempt + 1));
        continue;
      }

      return {
        ok: false,
        status: response.status,
        service,
        method,
        endpoint: endpointForLog,
        authExpired: diag.authExpired,
        error: diag.message,
        data: null,
      };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < maxRetries) {
        await delay(700 * (attempt + 1));
        continue;
      }
    }
  }

  const safeNetMsg = sanitizeDiagnosticText(lastErr?.message || 'خطأ غير متوقع في الشبكة', secrets);
  return {
    ok: false,
    status: 0,
    service,
    method,
    endpoint: endpointForLog,
    authExpired: false,
    error: `[${service === 'maqam' ? 'نظام المقام' : 'Rental Gate'} · ${method} ${endpointForLog}] فشل الاتصال بالخادم: ${safeNetMsg} (لم يتم تعديل أي بيانات مخزون).`,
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
    return { itemsPath: '$', sampleKeys: first ? flattenKeys(first) : [], count: payload.length, totalPagesPath: null, sampleItem: first };
  }
  if (!payload || typeof payload !== 'object') {
    return { itemsPath: '', sampleKeys: [], count: 0, totalPagesPath: null, sampleItem: null };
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
  const first = foundArr[0] && typeof foundArr[0] === 'object' ? foundArr[0] : null;
  return { itemsPath: foundPath, sampleKeys: first ? flattenKeys(first) : [], count: foundArr.length, totalPagesPath, sampleItem: first };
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
 * Independent Connection Test for Al Maqam (GET page=0&size=50). Never mutates inventory.
 */
export async function testMaqamConnection(maqamConn) {
  if (!maqamConn?.token || !String(maqamConn.token).trim()) {
    return {
      ok: false,
      status: 0,
      service: 'maqam',
      method: 'GET',
      endpoint: maqamConn?.endpointPath || '',
      authExpired: false,
      error: '[نظام المقام · GET] يرجى إدخال توكن المقام وحفظه محلياً قبل اختبار الاتصال.',
      data: null,
      schema: null,
      validatedUrl: null,
    };
  }

  const built = buildValidatedApiUrl({
    service: 'maqam',
    baseUrl: maqamConn.baseUrl,
    endpointPath: maqamConn.endpointPath || 'cars/admin-filter/availability-count',
    queryParams: { page: 0, size: 50 },
  });

  if (!built.ok) {
    return {
      ok: false,
      status: 400,
      service: 'maqam',
      method: 'GET',
      endpoint: built.endpoint,
      authExpired: false,
      error: `[نظام المقام · GET ${built.endpoint || '/'}] ${built.error}`,
      data: null,
      schema: null,
      validatedUrl: null,
    };
  }

  const res = await fetchHttpsWithRetry(
    built.url,
    { method: 'GET', headers: buildAuthHeaders(maqamConn) },
    1,
    { service: 'maqam', secrets: [maqamConn.token] }
  );

  return {
    ...res,
    validatedUrl: built.url,
    warnings: built.warnings,
    schema: res.ok ? inspectPayload(res.data) : null,
  };
}

/**
 * Independent Connection Test for Rental Gate (read-only). Never mutates inventory or guesses undocumented paths.
 */
export async function testRentalGateConnection(rgConn, rgEndpoints) {
  if (!rgConn?.token || !String(rgConn.token).trim()) {
    return {
      ok: false,
      status: 0,
      service: 'rentalgate',
      method: rgEndpoints?.readMethod || 'GET',
      endpoint: rgEndpoints?.readInventoryPath || '',
      authExpired: false,
      error: '[Rental Gate · GET] يرجى إدخال توكن Rental Gate وحفظه محلياً قبل اختبار الاتصال.',
      data: null,
      schema: null,
      validatedUrl: null,
    };
  }

  const built = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: rgConn.baseUrl,
    endpointPath: rgEndpoints?.readInventoryPath,
  });

  if (!built.ok) {
    return {
      ok: false,
      status: 400,
      service: 'rentalgate',
      method: rgEndpoints?.readMethod || 'GET',
      endpoint: built.endpoint,
      authExpired: false,
      error: `[Rental Gate · ${rgEndpoints?.readMethod || 'GET'} ${built.endpoint || '/'}] ${built.error}`,
      data: null,
      schema: null,
      validatedUrl: null,
    };
  }

  const method = rgEndpoints?.readMethod || 'GET';
  const res = await fetchHttpsWithRetry(
    built.url,
    { method, headers: buildAuthHeaders(rgConn) },
    1,
    { service: 'rentalgate', secrets: [rgConn.token] }
  );

  return {
    ...res,
    validatedUrl: built.url,
    warnings: built.warnings,
    schema: res.ok ? inspectPayload(res.data) : null,
  };
}

/**
 * Reads ALL pages from Maqam availability-count API (page=0..N, size=50) using strict URL constructor.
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

  const headers = buildAuthHeaders(maqamConn);
  const allRecords = [];
  let page = 0;
  let totalPages = 1;
  const MAX_PAGES = 200;

  while (page < totalPages && page < MAX_PAGES) {
    const built = buildValidatedApiUrl({
      service: 'maqam',
      baseUrl: maqamConn?.baseUrl,
      endpointPath: maqamConn?.endpointPath || 'cars/admin-filter/availability-count',
      queryParams: { page, size: 50 },
    });

    if (!built.ok) {
      return {
        ok: false,
        authExpired: false,
        error: `[نظام المقام · GET ${built.endpoint || '/'}] ${built.error}`,
        records: [], // Never return partial data on URL failure
        pagesRead: page,
      };
    }

    const res = await fetchHttpsWithRetry(
      built.url,
      { method: 'GET', headers },
      2,
      { service: 'maqam', secrets: [maqamConn?.token] }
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
    } else if (pageRecords.length === 50) {
      totalPages = page + 2;
    }

    page++;
    if (page < totalPages) await delay(350);
  }

  return { ok: true, authExpired: false, error: null, records: allRecords, pagesRead: page };
}

/**
 * Reads Rental Gate inventory strictly using validated, user-documented endpoint configuration.
 */
export async function fetchRentalGateInventory(rgConn, rgEndpoints) {
  if (!rgEndpoints?.docsConfirmed || !rgEndpoints?.readInventoryPath) {
    return {
      ok: false,
      authExpired: false,
      error: '[Rental Gate · GET] لم يتم إدخال وتوثيق رابط قراءة المخزون في Rental Gate بعد. يرجى إدخال المسار الرسمي من التوثيق أو تبويب Network.',
      records: [],
    };
  }

  const method = rgEndpoints.readMethod || 'GET';
  const built = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: rgConn?.baseUrl,
    endpointPath: rgEndpoints.readInventoryPath,
  });

  if (!built.ok) {
    return {
      ok: false,
      authExpired: false,
      error: `[Rental Gate · ${method} ${built.endpoint || '/'}] ${built.error}`,
      records: [],
    };
  }

  const res = await fetchHttpsWithRetry(
    built.url,
    { method, headers: buildAuthHeaders(rgConn) },
    2,
    { service: 'rentalgate', secrets: [rgConn?.token] }
  );
  if (!res.ok) {
    return { ok: false, authExpired: res.authExpired, error: res.error, records: [] };
  }

  const records = extractRecords(res.data, {
    itemsPath: rgEndpoints.itemsPath,
    carIdField: rgEndpoints.carIdField,
    carNameField: rgEndpoints.carNameField,
    branchIdField: rgEndpoints.branchIdField,
    branchNameField: rgEndpoints.branchNameField,
    countField: rgEndpoints.quantityField,
    modelYearField: rgEndpoints.modelYearField,
    categoryField: rgEndpoints.categoryField,
  });
  return { ok: true, authExpired: false, error: null, records };
}

/**
 * Updates a single car's inventory in Rental Gate ONLY when documented endpoint & params pass URL constructor validation,
 * then reads back inventory to verify the new count matches exactly.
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

  const built = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: rgConn?.baseUrl,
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
    ...buildAuthHeaders(rgConn),
    'Content-Type': 'application/json',
  };

  const writeRes = await fetchHttpsWithRetry(
    built.url,
    { method, headers, body: bodyText },
    2,
    { service: 'rentalgate', secrets: [rgConn?.token] }
  );

  if (!writeRes.ok) {
    return { ok: false, authExpired: writeRes.authExpired, verified: false, error: writeRes.error };
  }

  // Mandatory read-back verification after update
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

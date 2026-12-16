// Maqam – Rental Gate Inventory Sync | HTTPS API Clients & Schema Inspector
// Security: Tokens are never logged, never hardcoded, and only sent over HTTPS to allowed hosts.

const ALLOWED_HOSTS = new Set([
  'elmakam.net',
  'admin.almaqamrc.com.sa',
  'api.rentalgate.net',
  'admin.rentalgate.net',
]);

export function maskToken(token) {
  const clean = String(token || '').trim();
  if (!clean) return 'غير مُدخل';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
}

export function sanitizeText(message, secrets = []) {
  let safe = String(message || '');
  for (const s of secrets) {
    const trimmed = String(s || '').trim();
    if (trimmed.length >= 6) safe = safe.split(trimmed).join('[REDACTED_TOKEN]');
  }
  return safe.replace(/(Bearer|Token)\s+[A-Za-z0-9._\-+/=]{12,}/gi, '$1 [REDACTED_TOKEN]');
}

export function assertAllowedHttpsUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('مرفوض لأسباب أمنية: يجب استخدام HTTPS فقط.');
  }
  if (!ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error(`النطاق (${parsed.hostname}) غير مدرج ضمن نطاقات المقام وRental Gate المصرح بها.`);
  }
  return parsed.toString();
}

export function buildAuthHeaders(conn) {
  const headers = { Accept: 'application/json' };
  const token = String(conn.token || '').trim();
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

export async function fetchHttpsWithRetry(url, options = {}, maxRetries = 2) {
  const safeUrl = assertAllowedHttpsUrl(url);
  let lastErr = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(safeUrl, { ...options, signal: controller.signal });
      clearTimeout(timer);

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          status: response.status,
          authExpired: true,
          error: 'انتهت صلاحية التوكن أو لا يملك الصلاحية المطلوبة (HTTP ' + response.status + ').',
          data: null,
        };
      }

      if (response.status === 429 || response.status >= 500) {
        if (attempt < maxRetries) {
          await delay(800 * (attempt + 1));
          continue;
        }
        return {
          ok: false,
          status: response.status,
          authExpired: false,
          error: `خطأ مؤقت من الخادم (HTTP ${response.status}).`,
          data: null,
        };
      }

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? await response.json()
        : await response.text();

      return {
        ok: response.ok,
        status: response.status,
        authExpired: false,
        error: response.ok ? null : `فشل الطلب (HTTP ${response.status}).`,
        data,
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

  return {
    ok: false,
    status: 0,
    authExpired: false,
    error: `فشل الاتصال بالخادم: ${lastErr?.message || 'خطأ غير متوقع في الشبكة'}`,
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
 * Reads ALL pages from Maqam availability-count API (page=0..N, size=50).
 */
export async function fetchAllMaqamInventory(maqamConn, maqamFields) {
  if (!maqamFields.confirmed) {
    return { ok: false, authExpired: false, error: 'يجب فحص استجابة API المقام وتأكيد أسماء الحقول أولاً قبل القراءة الكاملة.', records: [], pagesRead: 0 };
  }
  const base = maqamConn.baseUrl.replace(/\/+$/, '');
  const path = (maqamConn.endpointPath || 'cars/admin-filter/availability-count').replace(/^\/+/, '');
  const headers = buildAuthHeaders(maqamConn);
  const allRecords = [];
  let page = 0;
  let totalPages = 1;
  const MAX_PAGES = 200;

  while (page < totalPages && page < MAX_PAGES) {
    const url = `${base}/${path}?page=${page}&size=50`;
    const res = await fetchHttpsWithRetry(url, { method: 'GET', headers });
    if (!res.ok) {
      return { ok: false, authExpired: res.authExpired, error: res.error, records: allRecords, pagesRead: page };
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
    if (page < totalPages) await delay(350); // Respect API rate limits
  }

  return { ok: true, authExpired: false, error: null, records: allRecords, pagesRead: page };
}

/**
 * Reads Rental Gate inventory strictly using user-documented endpoint configuration.
 */
export async function fetchRentalGateInventory(rgConn, rgEndpoints) {
  if (!rgEndpoints.docsConfirmed || !rgEndpoints.readInventoryPath) {
    return {
      ok: false,
      authExpired: false,
      error: 'لم يتم إدخال وتوثيق رابط قراءة المخزون في Rental Gate بعد. يرجى إدخال المسار الرسمي من التوثيق.',
      records: [],
    };
  }
  const base = rgConn.baseUrl.replace(/\/+$/, '');
  const path = rgEndpoints.readInventoryPath.replace(/^\/+/, '');
  const url = `${base}/${path}`;
  const res = await fetchHttpsWithRetry(url, {
    method: rgEndpoints.readMethod || 'GET',
    headers: buildAuthHeaders(rgConn),
  });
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
 * Updates a single car's inventory in Rental Gate ONLY when documented endpoint & template are confirmed,
 * then reads back inventory to verify the new count matches exactly.
 */
export async function updateRentalGateStockAndVerify(rgConn, rgEndpoints, { rgBranchId, rgCarId, targetCount }) {
  if (!rgEndpoints.docsConfirmed || !rgEndpoints.updateInventoryPath) {
    return { ok: false, authExpired: false, verified: false, error: 'واجهة تعديل المخزون في Rental Gate غير موثقة — تم التخطي للحماية.' };
  }
  const base = rgConn.baseUrl.replace(/\/+$/, '');
  const resolvedPath = rgEndpoints.updateInventoryPath
    .replace(/^\/+/, '')
    .replace(/\{\{branchId\}\}/g, encodeURIComponent(rgBranchId))
    .replace(/\{\{carId\}\}/g, encodeURIComponent(rgCarId));
  const url = `${base}/${resolvedPath}`;

  const bodyText = (rgEndpoints.updateBodyTemplate || '{"branchId":"{{branchId}}","carId":"{{carId}}","quantity":{{quantity}}}')
    .replace(/\{\{branchId\}\}/g, String(rgBranchId))
    .replace(/\{\{carId\}\}/g, String(rgCarId))
    .replace(/\{\{quantity\}\}/g, String(targetCount));

  const headers = {
    ...buildAuthHeaders(rgConn),
    'Content-Type': 'application/json',
  };

  const writeRes = await fetchHttpsWithRetry(url, {
    method: rgEndpoints.updateMethod || 'PUT',
    headers,
    body: bodyText,
  });

  if (!writeRes.ok) {
    return { ok: false, authExpired: writeRes.authExpired, verified: false, error: writeRes.error };
  }

  // Mandatory read-back verification after update
  await delay(350);
  const readBack = await fetchRentalGateInventory(rgConn, rgEndpoints);
  if (!readBack.ok) {
    return { ok: false, authExpired: readBack.authExpired, verified: false, error: 'تم إرسال التحديث لكن تعذرت إعادة القراءة للتحقق: ' + readBack.error };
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

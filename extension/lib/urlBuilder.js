// Maqam – Rental Gate Inventory Sync | Strict URL Builder & Safe HTTP Error Classifier (Chrome MV3)
// Prevents "Invalid path specified in request URL", duplicate prefixes (/api/api), undefined/null paths,
// and ensures Tokens & Cookies are NEVER logged.

export const PLATFORM_PROFILES = {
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

function isEmptyOrNullishLiteral(value) {
  if (value === null || value === undefined) return true;
  const trimmed = String(value).trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return lower === 'undefined' || lower === 'null' || lower === 'nan';
}

export function sanitizeDiagnosticText(message, secrets = []) {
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
 *   pathParams?: Record<string, string | number | null | undefined> | null;
 *   queryParams?: Record<string, string | number | null | undefined> | null;
 * }} input
 */
export function buildValidatedApiUrl({
  service,
  baseUrl,
  endpointPath,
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

  if (isEmptyOrNullishLiteral(baseUrl)) {
    return {
      ok: false,
      service,
      code: 'MISSING_BASE_URL',
      endpoint: String(endpointPath || ''),
      error: `رابط Base URL الخاص بـ ${profile.labelAr} فارغ أو غير محدد (undefined/null).`,
    };
  }

  let parsedBase;
  try {
    parsedBase = new URL(String(baseUrl).trim());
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
      error: `مسار الطلب (Endpoint) لـ ${profile.labelAr} فارغ أو غير محدد (undefined/null). يرجى إدخال المسار الفعلي من التوثيق أو طلبات Network.`,
    };
  }

  let rawEndpoint = String(endpointPath).trim();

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
    if (/^\/\//.test(rawEndpoint) || /[\s\r\n\t]/.test(rawEndpoint)) {
      return {
        ok: false,
        service,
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

  const rawSegments = endpointPathname.split('/').filter(Boolean);
  if (rawSegments.length === 0) {
    return {
      ok: false,
      service,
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
        service,
        code: 'INVALID_PATH',
        endpoint: endpointPathname,
        error: `المسار يحتوي على جزء غير صالح (${seg}) مما يسبب خطأ Invalid path specified in request URL.`,
      };
    }
  }

  const { mergedPathname, deduplicated } = mergePathSegments(parsedBase.pathname, endpointPathname);
  if (deduplicated) {
    warnings.push('تم منع تكرار بادئة المسار (مثل /api/api) تلقائياً.');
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

  parsedBase.searchParams.forEach((v, k) => finalUrl.searchParams.set(k, v));
  embeddedQueryParams.forEach((v, k) => finalUrl.searchParams.set(k, v));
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
      finalUrl.searchParams.set(k, String(v).trim());
    }
  }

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

  const normalizedBaseUrl = new URL(
    parsedBase.pathname.endsWith('/') ? parsedBase.pathname : `${parsedBase.pathname}/`,
    parsedBase.origin
  ).toString();

  return {
    ok: true,
    service,
    url: finalUrl.toString(),
    origin: finalUrl.origin,
    endpointPath: `${finalUrl.pathname}${finalUrl.search}`,
    normalizedBaseUrl,
    warnings,
  };
}

export function classifyHttpStatusError({ service, method, endpoint, status, serverDetail = '', secrets = [] }) {
  const safeMethod = String(method || 'GET').toUpperCase();
  const safeEndpoint = sanitizeDiagnosticText(endpoint || '/', secrets);
  const serviceLabel =
    service === 'maqam'
      ? 'نظام المقام'
      : service === 'rentalgate'
        ? 'Rental Gate'
        : 'لوحة Vercel';

  const safeDetail = serverDetail
    ? sanitizeDiagnosticText(String(serverDetail).slice(0, 180), secrets)
    : '';

  let explanation;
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
        'تجاوز حد الطلبات (HTTP 429): تم إرسال طلبات كثيرة مؤقتاً. ستتوقف المزامنة الحالية بأمان دون تعديل المخزون.';
      break;
    default:
      if (status >= 500) {
        retryable = true;
        explanation = `خطأ داخلي في خادم المنصة (HTTP ${status}): الخدمة غير متاحة مؤقتاً ولم يتم تعديل أي بيانات مخزون.`;
      } else {
        explanation = `استجابة غير متوقعة من الخادم (HTTP ${status}).`;
      }
  }

  const metaPrefix = `[${serviceLabel} · ${safeMethod} ${safeEndpoint}]`;
  const message = safeDetail
    ? `${metaPrefix} ${explanation} (${safeDetail})`
    : `${metaPrefix} ${explanation}`;

  return {
    service,
    method: safeMethod,
    endpoint: safeEndpoint,
    status,
    authExpired,
    retryable,
    message,
  };
}

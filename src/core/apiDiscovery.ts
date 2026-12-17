/**
 * Phase 4 & 7: Automatic API Discovery Engine (Read-Only GET ONLY).
 *
 * Capabilities:
 * - Parses user-supplied full HTTPS URLs or relative paths via parseEndpointInput().
 * - Probes verified network-observed endpoints + optional OpenAPI spec (strictly read-only GET).
 * - Discovers Branches, Companies, Cars, Car Details, Inventory, and Availability endpoints.
 * - Extracts Base URL, Path, HTTP Method, Query Params, Pagination format, and Sample Fields.
 * - NEVER executes write methods (PUT/PATCH/POST/DELETE) during discovery or connection tests.
 * - NEVER guesses external write endpoints.
 * - If one resource fails (401/403/404/500), records the clear reason & missing requirements
 *   and continues discovering remaining authorized resources.
 */

import type {
  DiscoveredEndpointRecord,
  DiscoveryResourceType,
  PlatformId,
} from './types';
import {
  PLATFORM_PROFILES,
  buildValidatedApiUrl,
  classifyHttpStatusError,
  parseEndpointInput,
} from './urlBuilder';
import {
  type ServerAuthConfig,
  buildSafeRequestHeaders,
  inspectPaginatedPayload,
} from './diagnosticProbe';

export interface DiscoveryCandidate {
  resourceType: DiscoveryResourceType;
  path: string;
  queryParams: Record<string, string | number>;
  source: DiscoveredEndpointRecord['source'];
}

export interface DiscoverPlatformApiOptions {
  service: PlatformId;
  baseUrl?: string;
  customReadPath?: string | null;
  customBranchesPath?: string | null;
  openApiUrlOrPath?: string | null;
  auth: ServerAuthConfig;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface DiscoverPlatformApiResult {
  service: PlatformId;
  baseUrl: string;
  ok: boolean;
  authVerified: boolean;
  endpoints: DiscoveredEndpointRecord[];
  bestCarsPath: string | null;
  bestBranchesPath: string | null;
  missingRequirements: string[];
  checkedAt: string;
}

const VERIFIED_CANDIDATES: Record<PlatformId, DiscoveryCandidate[]> = {
  maqam: [
    {
      resourceType: 'availability',
      path: '/cars/admin-filter/availability-count',
      queryParams: { page: 0, size: 50 },
      source: 'verified_registry',
    },
    {
      resourceType: 'branches',
      path: '/branches',
      queryParams: { page: 0, size: 50 },
      source: 'verified_registry',
    },
    {
      resourceType: 'companies',
      path: '/companies',
      queryParams: { page: 0, size: 50 },
      source: 'verified_registry',
    },
    {
      resourceType: 'cars',
      path: '/cars',
      queryParams: { page: 0, size: 50 },
      source: 'verified_registry',
    },
  ],
  rentalgate: [
    {
      resourceType: 'cars',
      path: '/cars/search',
      queryParams: { page: 0, size: 20 },
      source: 'verified_registry',
    },
    {
      resourceType: 'branches',
      path: '/branches',
      queryParams: { page: 0, size: 20 },
      source: 'verified_registry',
    },
    {
      resourceType: 'companies',
      path: '/companies',
      queryParams: { page: 0, size: 20 },
      source: 'verified_registry',
    },
    {
      resourceType: 'inventory',
      path: '/company-car-branches',
      queryParams: { page: 0, size: 20 },
      source: 'verified_registry',
    },
  ],
};

function classifyOpenApiResource(pathKey: string): DiscoveryResourceType | null {
  const lower = pathKey.toLowerCase();
  if (lower.includes('{')) return null; // Skip parameterized detail routes for bulk listing
  if (lower.includes('branch') && !lower.includes('car')) return 'branches';
  if (lower.includes('compan') && !lower.includes('car')) return 'companies';
  if (lower.includes('availability')) return 'availability';
  if (lower.includes('stock') || lower.includes('inventory') || lower.includes('car-branch')) {
    return 'inventory';
  }
  if (lower.includes('car') || lower.includes('vehicle')) return 'cars';
  return null;
}

async function probeSingleGetCandidate(params: {
  service: PlatformId;
  baseUrl: string;
  candidate: DiscoveryCandidate;
  headers: Record<string, string>;
  secrets: string[];
  timeoutMs: number;
  fetchImpl: typeof fetch;
  checkedAt: string;
}): Promise<DiscoveredEndpointRecord> {
  const built = buildValidatedApiUrl({
    service: params.service,
    baseUrl: params.baseUrl,
    method: 'GET',
    endpointPath: params.candidate.path,
    queryParams: params.candidate.queryParams,
  });

  const baseId = `disc-${params.service}-${params.candidate.resourceType}-${params.candidate.path.replace(/[^a-zA-Z0-9]/g, '_')}`;

  if (!built.ok) {
    return {
      id: baseId,
      service: params.service,
      resourceType: params.candidate.resourceType,
      method: 'GET',
      baseUrl: params.baseUrl,
      path: params.candidate.path,
      validatedUrl: null,
      queryParams: {},
      paginationParams: { pageParam: 'page', sizeParam: 'size', format: 'unknown', totalPages: null },
      status: 'failed',
      httpStatus: 400,
      recordsSampled: 0,
      sampleFields: [],
      source: params.candidate.source,
      reason: built.error,
      checkedAt: params.checkedAt,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);
  try {
    const res = await params.fetchImpl(built.url, {
      method: 'GET',
      headers: params.headers,
      signal: controller.signal,
      redirect: 'manual',
    });
    clearTimeout(timer);

    const contentType = res.headers.get('content-type') || '';
    const text = await res.text().catch(() => '');

    if (!res.ok) {
      const diag = classifyHttpStatusError({
        service: params.service,
        method: 'GET',
        endpoint: built.pathname,
        status: res.status,
        contentType,
        serverDetail: text.slice(0, 200),
        secrets: params.secrets,
      });

      const status: DiscoveredEndpointRecord['status'] =
        diag.category === 'auth_error'
          ? 'auth_required'
          : res.status === 404
            ? 'not_found'
            : 'failed';

      return {
        id: baseId,
        service: params.service,
        resourceType: params.candidate.resourceType,
        method: 'GET',
        baseUrl: built.baseUrl,
        path: params.candidate.path,
        validatedUrl: built.url,
        queryParams: built.queryParams,
        paginationParams: { pageParam: 'page', sizeParam: 'size', format: 'unknown', totalPages: null },
        status,
        httpStatus: res.status,
        recordsSampled: 0,
        sampleFields: [],
        source: params.candidate.source,
        reason: diag.message,
        checkedAt: params.checkedAt,
      };
    }

    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      return {
        id: baseId,
        service: params.service,
        resourceType: params.candidate.resourceType,
        method: 'GET',
        baseUrl: built.baseUrl,
        path: params.candidate.path,
        validatedUrl: built.url,
        queryParams: built.queryParams,
        paginationParams: { pageParam: 'page', sizeParam: 'size', format: 'unknown', totalPages: null },
        status: 'failed',
        httpStatus: res.status,
        recordsSampled: 0,
        sampleFields: [],
        source: params.candidate.source,
        reason: `استجاب الخادم برمز HTTP ${res.status} لكن المحتوى ليس JSON صالحاً.`,
        checkedAt: params.checkedAt,
      };
    }

    const pageInfo = inspectPaginatedPayload(parsed);
    return {
      id: baseId,
      service: params.service,
      resourceType: params.candidate.resourceType,
      method: 'GET',
      baseUrl: built.baseUrl,
      path: params.candidate.path,
      validatedUrl: built.url,
      queryParams: built.queryParams,
      paginationParams: {
        pageParam: 'page' in built.queryParams ? 'page' : 'page',
        sizeParam: 'size' in built.queryParams ? 'size' : 'size',
        format: pageInfo.format,
        totalPages: pageInfo.totalPages,
      },
      status: 'verified',
      httpStatus: res.status,
      recordsSampled: pageInfo.items.length,
      sampleFields: pageInfo.sampleFields,
      source: params.candidate.source,
      reason: `تم التحقق بنجاح (${pageInfo.format}) — قراءة ${pageInfo.items.length} سجل في الصفحة الأولى.`,
      checkedAt: params.checkedAt,
    };
  } catch (err: unknown) {
    clearTimeout(timer);
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `انتهت مهلة الاكتشاف بعد ${params.timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : 'تعذر الوصول إلى الخادم';
    return {
      id: baseId,
      service: params.service,
      resourceType: params.candidate.resourceType,
      method: 'GET',
      baseUrl: built.baseUrl,
      path: params.candidate.path,
      validatedUrl: built.url,
      queryParams: built.queryParams,
      paginationParams: { pageParam: 'page', sizeParam: 'size', format: 'unknown', totalPages: null },
      status: 'failed',
      httpStatus: 0,
      recordsSampled: 0,
      sampleFields: [],
      source: params.candidate.source,
      reason: msg,
      checkedAt: params.checkedAt,
    };
  }
}

/**
 * Discovers verified read-only GET endpoints for Al Maqam or Rental Gate.
 * Never performs write requests; if one endpoint fails, continues testing the rest.
 */
export async function discoverPlatformEndpoints(
  options: DiscoverPlatformApiOptions
): Promise<DiscoverPlatformApiResult> {
  const checkedAt = new Date().toISOString();
  const profile = PLATFORM_PROFILES[options.service];
  const baseUrl = (options.baseUrl || profile.defaultBaseUrl).trim().replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(2000, Math.min(12000, options.timeoutMs ?? 6000));
  const { headers, secrets } = buildSafeRequestHeaders(options.service, options.auth);

  const candidateQueue: DiscoveryCandidate[] = [];
  const seenPaths = new Set<string>();

  const enqueue = (cand: DiscoveryCandidate) => {
    const key = cand.path.trim().toLowerCase();
    if (!key || seenPaths.has(key)) return;
    seenPaths.add(key);
    candidateQueue.push(cand);
  };

  // 1. User-supplied paths first (parsed cleanly with parseEndpointInput)
  if (options.customReadPath && options.customReadPath.trim()) {
    const parsed = parseEndpointInput(options.customReadPath, options.service, baseUrl);
    if (parsed.ok && parsed.path) {
      enqueue({
        resourceType: options.service === 'maqam' ? 'availability' : 'cars',
        path: parsed.path,
        queryParams: Object.keys(parsed.queryParams).length > 0 ? parsed.queryParams : profile.defaultQueryParams,
        source: 'user_input',
      });
    }
  }
  if (options.customBranchesPath && options.customBranchesPath.trim()) {
    const parsed = parseEndpointInput(options.customBranchesPath, options.service, baseUrl);
    if (parsed.ok && parsed.path) {
      enqueue({
        resourceType: 'branches',
        path: parsed.path,
        queryParams: Object.keys(parsed.queryParams).length > 0 ? parsed.queryParams : profile.defaultQueryParams,
        source: 'user_input',
      });
    }
  }

  // 2. Optional OpenAPI Spec discovery (only when explicitly configured by user)
  if (options.openApiUrlOrPath && options.openApiUrlOrPath.trim()) {
    const parsedSpec = parseEndpointInput(options.openApiUrlOrPath, options.service, baseUrl);
    if (parsedSpec.ok) {
      const builtSpec = buildValidatedApiUrl({
        service: options.service,
        baseUrl: parsedSpec.baseUrl,
        method: 'GET',
        endpointPath: parsedSpec.path,
      });
      if (builtSpec.ok) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutMs);
          const specRes = await fetchImpl(builtSpec.url, {
            method: 'GET',
            headers,
            signal: controller.signal,
            redirect: 'manual',
          });
          clearTimeout(timer);
          if (specRes.ok) {
            const specJson = (await specRes.json().catch(() => null)) as {
              paths?: Record<string, Record<string, unknown>>;
            } | null;
            if (specJson?.paths && typeof specJson.paths === 'object') {
              for (const [specPath, methods] of Object.entries(specJson.paths)) {
                if (!methods || typeof methods !== 'object' || !('get' in methods)) continue;
                const resType = classifyOpenApiResource(specPath);
                if (resType) {
                  enqueue({
                    resourceType: resType,
                    path: specPath,
                    queryParams: profile.defaultQueryParams,
                    source: 'openapi_spec',
                  });
                }
              }
            }
          }
        } catch {
          // Non-fatal: continue with verified registry candidates
        }
      }
    }
  }

  // 3. Verified network-observed candidates for this platform
  for (const cand of VERIFIED_CANDIDATES[options.service]) {
    enqueue(cand);
  }

  // Probe primary verified candidate first; if auth fails on primary, still report clearly without hammering platform
  const results: DiscoveredEndpointRecord[] = [];
  for (let i = 0; i < candidateQueue.length; i++) {
    const cand = candidateQueue[i];
    const rec = await probeSingleGetCandidate({
      service: options.service,
      baseUrl,
      candidate: cand,
      headers,
      secrets,
      timeoutMs,
      fetchImpl,
      checkedAt,
    });
    results.push(rec);

    // If primary verified endpoint returns auth_required and user has NO credentials configured, avoid unnecessary noise
    if (i === 0 && rec.status === 'auth_required' && options.auth.scheme === 'none') {
      break;
    }
  }

  const verifiedEndpoints = results.filter((r) => r.status === 'verified');
  const bestCars =
    verifiedEndpoints.find((r) => r.resourceType === 'availability' || r.resourceType === 'cars') ||
    verifiedEndpoints.find((r) => r.resourceType === 'inventory') ||
    null;
  const bestBranches =
    verifiedEndpoints.find((r) => r.resourceType === 'branches') || null;

  const missingRequirements: string[] = [];
  if (verifiedEndpoints.length === 0) {
    const authErr = results.find((r) => r.status === 'auth_required');
    if (authErr) {
      missingRequirements.push(
        `المصادقة مطلوبة لمنصة ${profile.labelAr} (HTTP ${authErr.httpStatus ?? '401/403'}): أدخل بيانات المصادقة الرسمية وآلية المصادقة الصحيحة في مركز التكامل.`
      );
    } else {
      missingRequirements.push(
        `تعذر التحقق من أي مسار قراءة صالح لمنصة ${profile.labelAr}. راجع Base URL والمسار الرسمي.`
      );
    }
  } else if (!bestBranches) {
    missingRequirements.push(
      'لم يُكتشف مسار فروع مستقل (GET /branches) — سيتم استخراج الفروع تلقائياً من استجابة السيارات عند السحب.'
    );
  }

  return {
    service: options.service,
    baseUrl,
    ok: verifiedEndpoints.length > 0,
    authVerified: verifiedEndpoints.length > 0,
    endpoints: results,
    bestCarsPath: bestCars?.path ?? null,
    bestBranchesPath: bestBranches?.path ?? null,
    missingRequirements,
    checkedAt,
  };
}

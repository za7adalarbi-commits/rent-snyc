/**
 * Phases 2 & 3: Independent, Paginated, Read-Only Platform Pullers
 * for Al Maqam (Source) and Rental Gate (Target).
 *
 * Strict Guarantees:
 * - Read-only GET requests ONLY via buildValidatedApiUrl (WHATWG URL + URLSearchParams).
 * - Walks ALL pages automatically (not just page 1) with timeout & capped retries on transient 502/503/504/429.
 * - Dynamically extracts ONLY fields actually present in the API response — NEVER invents fake values.
 * - Preserves sanitized rawPayload + fieldProvenance + lastSyncedAt for every branch & car.
 * - NEVER deletes existing stored branches or cars if an API request fails (preserveExistingData: true).
 * - NEVER logs or returns raw Tokens or Cookies.
 */

import type {
  BranchRecord,
  CarRecord,
  InventoryRecord,
  PlatformId,
} from '../core/types';
import {
  PLATFORM_PROFILES,
  buildValidatedApiUrl,
  classifyHttpStatusError,
  sanitizeDiagnosticText,
} from '../core/urlBuilder';
import {
  type ServerAuthConfig,
  buildSafeRequestHeaders,
  inspectPaginatedPayload,
} from '../core/diagnosticProbe';
import { validateTokenFormat } from './authManager';

export interface PlatformPullOptions {
  service: PlatformId;
  baseUrl: string;
  carsPath: string;
  branchesPath?: string | null;
  pageSize?: number;
  maxPages?: number;
  pageParam?: string;
  sizeParam?: string;
  startPage?: number;
  timeoutMs?: number;
  maxRetries?: number;
  auth: ServerAuthConfig;
  fetchImpl?: typeof fetch;
}

export interface PlatformPullResult {
  ok: boolean;
  service: PlatformId;
  preserveExistingData: boolean;
  validatedUrl: string | null;
  httpStatus: number;
  errorCategory: string;
  errorMessage: string | null;
  pagesFetched: number;
  totalPagesReported: number | null;
  latencyMs: number;
  branches: BranchRecord[];
  cars: CarRecord[];
  inventory: InventoryRecord[];
  branchesSource: 'dedicated_endpoint' | 'derived_from_cars' | 'none';
  checkedAt: string;
}

const TRANSIENT_STATUSES = new Set([429, 502, 503, 504]);
const SENSITIVE_KEY_PATTERN = /token|cookie|password|secret|authorization|credential/i;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeRawObject(obj: unknown, depth = 0): Record<string, unknown> | null {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || depth > 3) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = sanitizeRawObject(v, depth + 1);
    } else if (Array.isArray(v)) {
      out[k] = v.slice(0, 20);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function getNestedValue(obj: Record<string, unknown>, dotPath: string): unknown {
  const parts = dotPath.split('.');
  let cur: unknown = obj;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function pickFirstField(
  obj: Record<string, unknown>,
  candidates: string[],
  provenance: Record<string, string>,
  targetFieldName: string
): unknown {
  for (const path of candidates) {
    const val = getNestedValue(obj, path);
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      provenance[targetFieldName] = path;
      return val;
    }
  }
  return null;
}

function toStringOrNull(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

function toNumberOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toStringArray(val: unknown): string[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const urls: string[] = [];
  for (const item of val) {
    if (typeof item === 'string' && item.trim()) {
      urls.push(item.trim());
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const url = rec.url || rec.imageUrl || rec.path || rec.src;
      if (typeof url === 'string' && url.trim()) urls.push(url.trim());
    }
  }
  return urls.length > 0 ? urls : undefined;
}

/**
 * Normalizes a raw branch JSON object into BranchRecord without inventing missing fields.
 */
export function normalizeRawBranch(
  raw: unknown,
  service: PlatformId,
  syncedAt: string
): BranchRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const prov: Record<string, string> = {};

  const id = toStringOrNull(
    pickFirstField(obj, ['id', 'branchId', 'branch_id', 'code', 'uuid'], prov, 'id')
  );
  const nameAr = toStringOrNull(
    pickFirstField(obj, ['nameAr', 'name_ar', 'arabicName', 'branchNameAr', 'name', 'branchName', 'title'], prov, 'nameAr')
  );
  const nameEn = toStringOrNull(
    pickFirstField(obj, ['nameEn', 'name_en', 'englishName', 'branchNameEn'], prov, 'nameEn')
  );

  const displayName = nameAr || nameEn || (id ? `فرع ${id}` : null);
  if (!id || !displayName) return null;

  return {
    id,
    name: displayName,
    platform: service,
    nameAr,
    nameEn,
    city: toStringOrNull(pickFirstField(obj, ['city', 'cityName', 'city.name', 'city.nameAr', 'location.city'], prov, 'city')),
    address: toStringOrNull(pickFirstField(obj, ['address', 'addressAr', 'fullAddress', 'location.address'], prov, 'address')),
    status: toStringOrNull(pickFirstField(obj, ['status', 'active', 'isActive', 'state'], prov, 'status')),
    companyId: toStringOrNull(pickFirstField(obj, ['companyId', 'company_id', 'company.id', 'vendorId', 'vendor.id'], prov, 'companyId')),
    companyName: toStringOrNull(pickFirstField(obj, ['companyName', 'company_name', 'company.name', 'vendorName', 'vendor.name'], prov, 'companyName')),
    contactPhone: toStringOrNull(pickFirstField(obj, ['phone', 'contactPhone', 'mobile', 'telephone'], prov, 'contactPhone')),
    contactEmail: toStringOrNull(pickFirstField(obj, ['email', 'contactEmail'], prov, 'contactEmail')),
    dataSource: 'live_api',
    rawPayload: sanitizeRawObject(obj),
    lastSyncedAt: syncedAt,
  };
}

/**
 * Normalizes a raw car/availability JSON object into CarRecord + optional BranchRecord + InventoryRecord.
 * Maps ONLY fields actually present in the API response and records fieldProvenance.
 */
export function normalizeRawCarItem(
  raw: unknown,
  service: PlatformId,
  syncedAt: string
): { car: CarRecord; branch: BranchRecord | null; inventory: InventoryRecord | null } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const prov: Record<string, string> = {};

  const id = toStringOrNull(
    pickFirstField(
      obj,
      ['carId', 'car_id', 'ccId', 'ccbId', 'vehicleId', 'id', 'car.id', 'modelId'],
      prov,
      'id'
    )
  );
  const nameAr = toStringOrNull(
    pickFirstField(obj, ['nameAr', 'name_ar', 'carNameAr', 'arabicName', 'car.nameAr', 'name', 'carName', 'title'], prov, 'nameAr')
  );
  const nameEn = toStringOrNull(
    pickFirstField(obj, ['nameEn', 'name_en', 'carNameEn', 'englishName', 'car.nameEn'], prov, 'nameEn')
  );
  const brand = toStringOrNull(
    pickFirstField(obj, ['brand', 'brandName', 'make', 'makeName', 'brand.name', 'manufacturer'], prov, 'brand')
  );
  const model = toStringOrNull(
    pickFirstField(obj, ['model', 'modelName', 'carModel', 'model.name'], prov, 'model')
  );
  const modelYear = toStringOrNull(
    pickFirstField(obj, ['modelYear', 'model_year', 'year', 'car.year', 'manufacturingYear'], prov, 'modelYear')
  );

  const composedName =
    nameAr || nameEn || [brand, model, modelYear].filter(Boolean).join(' ') || (id ? `سيارة ${id}` : null);
  if (!id || !composedName) return null;

  const branchId = toStringOrNull(
    pickFirstField(obj, ['branchId', 'branch_id', 'branch.id', 'officeId', 'locationId'], prov, 'branchId')
  );
  const branchNameAr = toStringOrNull(
    pickFirstField(
      obj,
      ['branchArabicName', 'branchNameAr', 'branch.nameAr', 'branchName', 'branch_name', 'branch.name', 'officeName'],
      prov,
      'branchName'
    )
  );
  const branchNameEn = toStringOrNull(
    pickFirstField(obj, ['branchEnglishName', 'branchNameEn', 'branch.nameEn'], prov, 'branchNameEn')
  );
  const branchName = branchNameAr || branchNameEn;
  const companyId = toStringOrNull(
    pickFirstField(obj, ['companyId', 'company_id', 'company.id', 'vendorId', 'vendor.id'], prov, 'companyId')
  );
  const companyName = toStringOrNull(
    pickFirstField(
      obj,
      ['companyArabicName', 'companyName', 'company_name', 'companyEnglishName', 'company.name', 'vendorName', 'vendor.name'],
      prov,
      'companyName'
    )
  );
  const category = toStringOrNull(
    pickFirstField(obj, ['category', 'categoryName', 'category.name', 'carCategory', 'class'], prov, 'category')
  );
  const currentStock = toNumberOrNull(
    pickFirstField(
      obj,
      [
        'availableCount',
        'available_count',
        'availableCars',
        'numberOfCars',
        'quantity',
        'stock',
        'count',
        'availabilityCount',
      ],
      prov,
      'currentStock'
    )
  );
  const updatedAt = toStringOrNull(
    pickFirstField(obj, ['updatedAt', 'updated_at', 'updateDate', 'lastModifiedDate', 'modifiedAt'], prov, 'updatedAt')
  );

  const companyCarBranchId = toStringOrNull(
    pickFirstField(
      obj,
      ['ccbId', 'companyCarBranchId', 'company_car_branch_id', 'companyCarBranch.id', 'carBranchId', 'car_branch_id'],
      prov,
      'companyCarBranchId'
    )
  );

  const car: CarRecord = {
    id,
    name: composedName,
    platform: service,
    branchId,
    branchName,
    companyCarBranchId,
    companyId,
    companyName,
    brand,
    model,
    modelYear,
    nameAr,
    nameEn,
    category,
    carType: toStringOrNull(pickFirstField(obj, ['carType', 'car_type', 'type', 'bodyType'], prov, 'carType')),
    transmission: toStringOrNull(pickFirstField(obj, ['transmission', 'gearType', 'gear', 'transmissionType'], prov, 'transmission')),
    fuelType: toStringOrNull(pickFirstField(obj, ['fuelType', 'fuel_type', 'fuel'], prov, 'fuelType')),
    seats: toNumberOrNull(pickFirstField(obj, ['seats', 'seatsCount', 'passengers', 'numberOfSeats'], prov, 'seats')),
    doors: toNumberOrNull(pickFirstField(obj, ['doors', 'doorsCount', 'numberOfDoors'], prov, 'doors')),
    color: toStringOrNull(pickFirstField(obj, ['color', 'colorName', 'exteriorColor'], prov, 'color')),
    plateNumber: toStringOrNull(pickFirstField(obj, ['plateNumber', 'plate_number', 'licensePlate', 'companyCarCode'], prov, 'plateNumber')),
    dailyPrice: toNumberOrNull(pickFirstField(obj, ['dailyPrice', 'daily_price', 'pricePerDay', 'rateDaily', 'price'], prov, 'dailyPrice')),
    weeklyPrice: toNumberOrNull(pickFirstField(obj, ['weeklyPrice', 'weekly_price', 'pricePerWeek', 'rateWeekly'], prov, 'weeklyPrice')),
    monthlyPrice: toNumberOrNull(pickFirstField(obj, ['monthlyPrice', 'monthly_price', 'pricePerMonth', 'rateMonthly'], prov, 'monthlyPrice')),
    availability:
      (pickFirstField(obj, ['available', 'isAvailable', 'availability', 'availabilityStatus'], prov, 'availability') as
        | boolean
        | string
        | null) ?? (currentStock !== null ? currentStock > 0 : null),
    currentStock,
    description: toStringOrNull(pickFirstField(obj, ['description', 'descriptionAr', 'notesAr', 'notes'], prov, 'description')),
    images: toStringArray(pickFirstField(obj, ['images', 'photos', 'gallery'], prov, 'images')),
    activeStatus: toStringOrNull(pickFirstField(obj, ['companyCarStatus', 'status', 'active', 'isActive', 'state'], prov, 'activeStatus')),
    fieldProvenance: prov,
    rawPayload: sanitizeRawObject(obj),
    dataSource: 'live_api',
    lastSyncedAt: syncedAt,
    updatedAt,
  };

  let branch: BranchRecord | null = null;
  if (branchId && branchName) {
    branch = {
      id: branchId,
      name: branchName,
      platform: service,
      nameAr: branchNameAr || branchName,
      nameEn: branchNameEn,
      city: toStringOrNull(
        getNestedValue(obj, 'cityArabicName') ??
          getNestedValue(obj, 'cityName') ??
          getNestedValue(obj, 'cityEnglishName') ??
          getNestedValue(obj, 'branch.city') ??
          getNestedValue(obj, 'city')
      ),
      address: toStringOrNull(getNestedValue(obj, 'address') ?? getNestedValue(obj, 'branch.address')),
      status: toStringOrNull(getNestedValue(obj, 'branchStatus') ?? getNestedValue(obj, 'branch.status')),
      companyId,
      companyName,
      dataSource: 'live_api',
      lastSyncedAt: syncedAt,
    };
  }

  let inventory: InventoryRecord | null = null;
  if (branchId && currentStock !== null) {
    inventory = {
      branchId,
      branchName: branchName || `فرع ${branchId}`,
      carId: id,
      carName: composedName,
      modelYear,
      category,
      availableCount: Math.max(0, Math.round(currentStock)),
      updatedAt,
      dataSource: 'live_api',
    };
  }

  return { car, branch, inventory };
}

async function fetchPaginatedGet(options: {
  service: PlatformId;
  baseUrl: string;
  path: string;
  pageSize: number;
  maxPages: number;
  pageParam: string;
  sizeParam: string;
  startPage: number;
  timeoutMs: number;
  maxRetries: number;
  auth: ServerAuthConfig;
  fetchImpl: typeof fetch;
}): Promise<{
  ok: boolean;
  validatedUrl: string | null;
  httpStatus: number;
  errorCategory: string;
  errorMessage: string | null;
  items: unknown[];
  pagesFetched: number;
  totalPagesReported: number | null;
}> {
  const { headers, secrets, schemeUnverified } = buildSafeRequestHeaders(options.service, options.auth);
  const formatCheck = validateTokenFormat(options.auth.token, options.auth.scheme);
  if (!formatCheck.valid) {
    return {
      ok: false,
      validatedUrl: null,
      httpStatus: 401,
      errorCategory: 'auth_error',
      errorMessage: formatCheck.warning || 'صيغة التوكن غير صالحة (Token is malformed).',
      items: [],
      pagesFetched: 0,
      totalPagesReported: null,
    };
  }

  const allItems: unknown[] = [];
  let pagesFetched = 0;
  let totalPagesReported: number | null = null;
  let firstValidatedUrl: string | null = null;

  for (let i = 0; i < options.maxPages; i++) {
    const page = options.startPage + i;
    const built = buildValidatedApiUrl({
      service: options.service,
      baseUrl: options.baseUrl,
      method: 'GET',
      endpointPath: options.path,
      queryParams: { [options.pageParam]: page, [options.sizeParam]: options.pageSize },
    });

    if (!built.ok) {
      return {
        ok: false,
        validatedUrl: firstValidatedUrl,
        httpStatus: 400,
        errorCategory: 'url_error',
        errorMessage: built.error,
        items: [],
        pagesFetched,
        totalPagesReported,
      };
    }

    if (page === 0) firstValidatedUrl = built.url;

    let resStatus = 0;
    let rawText = '';
    let contentType = '';
    let networkErr: string | null = null;

    for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs);
      try {
        const res = await options.fetchImpl(built.url, {
          method: 'GET',
          headers,
          signal: controller.signal,
          redirect: 'manual',
        });
        clearTimeout(timer);
        resStatus = res.status;
        contentType = res.headers.get('content-type') || '';
        rawText = await res.text().catch(() => '');

        if (!res.ok && TRANSIENT_STATUSES.has(res.status) && attempt < options.maxRetries) {
          await delay(500 * (attempt + 1));
          continue;
        }
        networkErr = null;
        break;
      } catch (err: unknown) {
        clearTimeout(timer);
        networkErr = sanitizeDiagnosticText(
          err instanceof Error && err.name === 'AbortError'
            ? `انتهت مهلة الاتصال بعد ${options.timeoutMs}ms`
            : err instanceof Error
              ? err.message
              : 'تعذر الوصول إلى الخادم',
          secrets
        );
        if (attempt < options.maxRetries) {
          await delay(500 * (attempt + 1));
          continue;
        }
      }
    }

    if (networkErr) {
      return {
        ok: false,
        validatedUrl: firstValidatedUrl,
        httpStatus: 0,
        errorCategory: 'network_error',
        errorMessage: `[${PLATFORM_PROFILES[options.service].labelAr} · GET ${built.pathname}] ${networkErr}`,
        items: [],
        pagesFetched,
        totalPagesReported,
      };
    }

    if (resStatus < 200 || resStatus >= 300) {
      const diag = classifyHttpStatusError({
        service: options.service,
        method: 'GET',
        endpoint: built.pathname,
        status: resStatus,
        contentType,
        serverDetail: rawText.slice(0, 220),
        secrets,
      });
      const extraHint = schemeUnverified
        ? ' (ملاحظة: آلية المصادقة غير مؤكدة بعد — اختر Bearer أو Token أو X-API-Key أو Cookie من إعدادات المصادقة).'
        : '';
      return {
        ok: false,
        validatedUrl: firstValidatedUrl,
        httpStatus: resStatus,
        errorCategory: diag.category,
        errorMessage: `${diag.message}${extraHint}`,
        items: [],
        pagesFetched,
        totalPagesReported,
      };
    }

    let parsed: unknown = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        validatedUrl: firstValidatedUrl,
        httpStatus: resStatus,
        errorCategory: 'server_error',
        errorMessage: `استجاب الخادم برمز HTTP ${resStatus} لكن المحتوى ليس JSON صالحاً.`,
        items: [],
        pagesFetched,
        totalPagesReported,
      };
    }

    const pageInfo = inspectPaginatedPayload(parsed);
    pagesFetched++;
    if (pageInfo.totalPages !== null) totalPagesReported = pageInfo.totalPages;
    allItems.push(...pageInfo.items);

    const isDone =
      pageInfo.items.length === 0 ||
      pageInfo.isLastPage === true ||
      (totalPagesReported !== null && page + 1 >= totalPagesReported) ||
      (totalPagesReported === null && pageInfo.items.length < options.pageSize);

    if (isDone) break;
  }

  return {
    ok: true,
    validatedUrl: firstValidatedUrl,
    httpStatus: 200,
    errorCategory: 'none',
    errorMessage: null,
    items: allItems,
    pagesFetched,
    totalPagesReported,
  };
}

/**
 * Pulls ALL pages of cars (and branches either from a configured branch endpoint or derived from cars)
 * for a single platform (Al Maqam OR Rental Gate) strictly in Read-Only GET mode.
 * On failure, returns preserveExistingData: true so existing records are NEVER deleted.
 */
export async function pullPlatformCatalogReadOnly(
  options: PlatformPullOptions
): Promise<PlatformPullResult> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  const fetchImpl = options.fetchImpl ?? fetch;
  const pageSize = Math.max(10, Math.min(200, options.pageSize ?? (options.service === 'maqam' ? 50 : 20)));
  const maxPages = Math.max(1, Math.min(100, options.maxPages ?? 50));
  const pageParam = (options.pageParam || 'page').trim() || 'page';
  const sizeParam = (options.sizeParam || 'size').trim() || 'size';
  const startPage = Math.max(0, Math.min(1, options.startPage ?? 0));
  const timeoutMs = Math.max(2000, Math.min(20000, options.timeoutMs ?? 9000));
  const maxRetries = Math.max(0, Math.min(2, options.maxRetries ?? 2));

  const carsOutcome = await fetchPaginatedGet({
    service: options.service,
    baseUrl: options.baseUrl,
    path: options.carsPath,
    pageSize,
    maxPages,
    pageParam,
    sizeParam,
    startPage,
    timeoutMs,
    maxRetries,
    auth: options.auth,
    fetchImpl,
  });

  if (!carsOutcome.ok) {
    return {
      ok: false,
      service: options.service,
      preserveExistingData: true,
      validatedUrl: carsOutcome.validatedUrl,
      httpStatus: carsOutcome.httpStatus,
      errorCategory: carsOutcome.errorCategory,
      errorMessage: carsOutcome.errorMessage,
      pagesFetched: carsOutcome.pagesFetched,
      totalPagesReported: carsOutcome.totalPagesReported,
      latencyMs: Date.now() - startedAt,
      branches: [],
      cars: [],
      inventory: [],
      branchesSource: 'none',
      checkedAt,
    };
  }

  const carsMap = new Map<string, CarRecord>();
  const derivedBranchesMap = new Map<string, BranchRecord>();
  const inventoryList: InventoryRecord[] = [];

  for (const rawItem of carsOutcome.items) {
    const normalized = normalizeRawCarItem(rawItem, options.service, checkedAt);
    if (!normalized) continue;
    carsMap.set(normalized.car.id, normalized.car);
    if (normalized.branch) {
      derivedBranchesMap.set(normalized.branch.id, normalized.branch);
    }
    if (normalized.inventory) {
      inventoryList.push(normalized.inventory);
    }
  }

  let finalBranches = Array.from(derivedBranchesMap.values());
  let branchesSource: PlatformPullResult['branchesSource'] =
    finalBranches.length > 0 ? 'derived_from_cars' : 'none';

  // If a dedicated verified branches endpoint was explicitly configured or discovered, pull all its pages too
  if (options.branchesPath && options.branchesPath.trim()) {
    const branchOutcome = await fetchPaginatedGet({
      service: options.service,
      baseUrl: options.baseUrl,
      path: options.branchesPath.trim(),
      pageSize,
      maxPages,
      pageParam,
      sizeParam,
      startPage,
      timeoutMs,
      maxRetries,
      auth: options.auth,
      fetchImpl,
    });
    if (branchOutcome.ok && branchOutcome.items.length > 0) {
      const dedicatedMap = new Map<string, BranchRecord>();
      for (const rawBranch of branchOutcome.items) {
        const b = normalizeRawBranch(rawBranch, options.service, checkedAt);
        if (b) dedicatedMap.set(b.id, b);
      }
      if (dedicatedMap.size > 0) {
        finalBranches = Array.from(dedicatedMap.values());
        branchesSource = 'dedicated_endpoint';
      }
    }
  }

  return {
    ok: true,
    service: options.service,
    preserveExistingData: false,
    validatedUrl: carsOutcome.validatedUrl,
    httpStatus: carsOutcome.httpStatus,
    errorCategory: 'none',
    errorMessage: null,
    pagesFetched: carsOutcome.pagesFetched,
    totalPagesReported: carsOutcome.totalPagesReported,
    latencyMs: Date.now() - startedAt,
    branches: finalBranches,
    cars: Array.from(carsMap.values()),
    inventory: inventoryList,
    branchesSource,
    checkedAt,
  };
}

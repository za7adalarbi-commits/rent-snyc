import type { InventoryRecord } from './types';

export interface DiscoveredSchema {
  itemsPath: string;
  sampleKeys: string[];
  totalItemsInSample: number;
  paginationHints: {
    totalPagesPath: string | null;
    totalElementsPath: string | null;
    hasNext: boolean;
  };
  sampleItem: Record<string, unknown> | null;
}

/**
 * Safely reads a dotted path (e.g., "data.content" or "branch.name") from an unknown object.
 */
export function getByPath(obj: unknown, path: string): unknown {
  if (!path || path === '$') return obj;
  const parts = path.split('.').filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      return undefined;
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/**
 * Collects flattened leaf/nested key paths from a sample record (up to depth 3)
 * so the user can inspect the EXACT real API response fields without guessing.
 */
export function flattenObjectKeys(
  obj: Record<string, unknown>,
  prefix = '',
  depth = 0
): string[] {
  if (depth > 3) return [];
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenObjectKeys(v as Record<string, unknown>, fullKey, depth + 1));
    } else {
      keys.push(fullKey);
    }
  }
  return keys;
}

/**
 * Inspects an actual JSON API response to find the array of records,
 * actual field keys, and pagination metadata — without hardcoding assumptions.
 */
export function inspectApiPayload(payload: unknown): DiscoveredSchema {
  if (Array.isArray(payload)) {
    const first =
      payload.length > 0 && typeof payload[0] === 'object' && payload[0] !== null
        ? (payload[0] as Record<string, unknown>)
        : null;
    return {
      itemsPath: '$',
      sampleKeys: first ? flattenObjectKeys(first) : [],
      totalItemsInSample: payload.length,
      paginationHints: { totalPagesPath: null, totalElementsPath: null, hasNext: false },
      sampleItem: first,
    };
  }

  if (!payload || typeof payload !== 'object') {
    return {
      itemsPath: '',
      sampleKeys: [],
      totalItemsInSample: 0,
      paginationHints: { totalPagesPath: null, totalElementsPath: null, hasNext: false },
      sampleItem: null,
    };
  }

  // Breadth-first search for the primary array of objects
  const queue: Array<{ node: Record<string, unknown>; path: string }> = [
    { node: payload as Record<string, unknown>, path: '' },
  ];

  let foundPath = '';
  let foundArray: unknown[] = [];

  while (queue.length > 0) {
    const { node, path } = queue.shift()!;
    for (const [k, v] of Object.entries(node)) {
      const nextPath = path ? `${path}.${k}` : k;
      if (Array.isArray(v) && (v.length === 0 || typeof v[0] === 'object')) {
        if (v.length > foundArray.length || !foundPath) {
          foundPath = nextPath;
          foundArray = v;
        }
      } else if (v && typeof v === 'object' && !Array.isArray(v) && nextPath.split('.').length < 3) {
        queue.push({ node: v as Record<string, unknown>, path: nextPath });
      }
    }
  }

  // Detect pagination metadata paths if present
  const rootKeys = flattenObjectKeys(payload as Record<string, unknown>);
  const totalPagesPath =
    rootKeys.find((k) => /(total_?pages|last_?page|page_?count)$/i.test(k)) ?? null;
  const totalElementsPath =
    rootKeys.find((k) => /(total_?elements|total_?items|total_?count|total)$/i.test(k)) ?? null;
  const hasNext = rootKeys.some((k) => /(next|has_?next|next_?page)/i.test(k));

  const first =
    foundArray.length > 0 && typeof foundArray[0] === 'object' && foundArray[0] !== null
      ? (foundArray[0] as Record<string, unknown>)
      : null;

  return {
    itemsPath: foundPath,
    sampleKeys: first ? flattenObjectKeys(first) : [],
    totalItemsInSample: foundArray.length,
    paginationHints: { totalPagesPath, totalElementsPath, hasNext },
    sampleItem: first,
  };
}

export interface FieldExtractionMap {
  itemsPath: string;
  carIdField: string;
  carNameField: string;
  branchIdField: string;
  branchNameField: string;
  countField: string;
  modelYearField?: string;
  categoryField?: string;
}

/**
 * Extracts normalized InventoryRecord rows strictly using user-confirmed field paths.
 */
export function extractInventoryFromPayload(
  payload: unknown,
  fields: FieldExtractionMap
): InventoryRecord[] {
  const rawList = getByPath(payload, fields.itemsPath);
  if (!Array.isArray(rawList)) return [];

  const records: InventoryRecord[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const carId = String(getByPath(item, fields.carIdField) ?? '').trim();
    const carName = String(getByPath(item, fields.carNameField) ?? '').trim();
    const branchId = String(getByPath(item, fields.branchIdField) ?? '').trim();
    const branchName = String(getByPath(item, fields.branchNameField) ?? '').trim();
    const rawCount = getByPath(item, fields.countField);
    const availableCount = Number(rawCount);

    if (!carId || !carName || !branchId || !branchName || Number.isNaN(availableCount)) {
      continue;
    }

    const rawYear = fields.modelYearField ? getByPath(item, fields.modelYearField) : null;
    const rawCat = fields.categoryField ? getByPath(item, fields.categoryField) : null;

    records.push({
      branchId,
      branchName,
      carId,
      carName,
      modelYear: rawYear != null && String(rawYear).trim() ? String(rawYear).trim() : null,
      category: rawCat != null && String(rawCat).trim() ? String(rawCat).trim() : null,
      availableCount: Math.max(0, Math.floor(availableCount)),
    });
  }
  return records;
}

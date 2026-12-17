import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SYNONYMS,
  evaluateCarMappings,
  suggestBranchMatchStructured,
} from './matching';
import {
  applyRollbackToInventory,
  buildInventoryComparisonRows,
  computeDryRunPlan,
  filterIncrementalInventory,
} from './syncEngine';
import { classifyHttpStatusError } from './urlBuilder';
import {
  getPlatformAuthStatus,
  setRuntimePlatformCredentials,
  validateTokenFormat,
} from '../lib/authManager';
import { pullPlatformCatalogReadOnly } from '../lib/platformPullers';
import type { BranchRecord, CarMapping, CarRecord, InventoryRecord, SyncAuditChange } from './types';

test('Phase 1: HTTP 401 Token is malformed is classified specifically as auth_error', () => {
  const diag = classifyHttpStatusError({
    service: 'maqam',
    method: 'GET',
    endpoint: '/cars/admin-filter/availability-count',
    status: 401,
    serverDetail: '{"message":"Token is malformed"}',
  });
  assert.equal(diag.category, 'auth_error');
  assert.equal(diag.authExpired, true);
  assert.equal(diag.retryable, false);
  assert.match(diag.message, /Token is malformed/);
});

test('Phase 2: Structured branch matching uses official ID, city, company, and address — not name similarity alone', () => {
  const maqamBranch: BranchRecord = {
    id: 'MQ-10',
    name: 'فرع المطار الجديد',
    city: 'جدة',
    companyName: 'شركة المقام',
    address: 'مطار الملك عبدالعزيز الصالة 1',
  };
  const rgBranches: BranchRecord[] = [
    {
      id: 'RG-WRONG-CITY',
      name: 'فرع المطار الجديد',
      city: 'الرياض',
      companyName: 'شركة أخرى',
      address: 'مطار الملك خالد',
    },
    {
      id: 'RG-RIGHT-CITY',
      name: 'مطار الملك عبدالعزيز',
      city: 'جدة',
      companyName: 'شركة المقام',
      address: 'الصالة 1 مطار الملك عبدالعزيز',
    },
  ];

  const match = suggestBranchMatchStructured(maqamBranch, rgBranches);
  assert.ok(match);
  assert.equal(match.rgBranch.id, 'RG-RIGHT-CITY');
  assert.equal(match.basis, 'company_city_address');
});

test('Phase 4: Car Mapping Engine evaluates all 5 states (Matched, Possible Match, Needs Review, Conflict, Unmatched) and blocks unconfirmed/conflicted updates', () => {
  const maqamCars: CarRecord[] = [
    { id: 'M1', name: 'Toyota Camry 2026', brand: 'Toyota', model: 'Camry', modelYear: '2026', category: 'سيدان' },
    { id: 'M2', name: 'Toyota Camry 2026 Alt', brand: 'Toyota', model: 'Camry', modelYear: '2026', category: 'سيدان' },
    { id: 'M3', name: 'Hyundai Elantra 2025', brand: 'Hyundai', model: 'Elantra', modelYear: '2025', category: 'سيدان' },
    { id: 'M4', name: 'Changan Alsvin 2025', brand: 'Changan', model: 'Alsvin', modelYear: '2025', category: 'اقتصادية' },
    { id: 'M5', name: 'Rare Exotic 2026', brand: 'Lotus', model: 'Emira', modelYear: '2026', category: 'رياضية' },
  ];

  const rgCars: CarRecord[] = [
    { id: 'R1', name: 'كامري 2026', brand: 'Toyota', model: 'Camry', modelYear: '2026', category: 'سيدان' },
    { id: 'R3', name: 'هيونداي إلنترا 2025', brand: 'Hyundai', model: 'Elantra', modelYear: '2025', category: 'سيدان' },
    { id: 'R4', name: 'شانجان السفن 2025', brand: 'Changan', model: 'Alsvin', modelYear: '2025', category: 'اقتصادية' },
  ];

  // M1 & M2 both claim R1 -> Conflict! M3 unconfirmed -> Possible Match; M4 saved unconfirmed -> Needs Review; M5 -> Unmatched
  const existing: CarMapping[] = [
    {
      maqamCarId: 'M1',
      maqamCarName: 'Toyota Camry 2026',
      maqamYear: '2026',
      maqamCategory: 'سيدان',
      rgCarId: 'R1',
      rgCarName: 'كامري 2026',
      rgYear: '2026',
      rgCategory: 'سيدان',
      confirmed: true,
      confidenceScore: 98,
      matchReason: 'ok',
      updatedAt: new Date().toISOString(),
    },
    {
      maqamCarId: 'M2',
      maqamCarName: 'Toyota Camry 2026 Alt',
      maqamYear: '2026',
      maqamCategory: 'سيدان',
      rgCarId: 'R1',
      rgCarName: 'كامري 2026',
      rgYear: '2026',
      rgCategory: 'سيدان',
      confirmed: true,
      confidenceScore: 90,
      matchReason: 'dup',
      updatedAt: new Date().toISOString(),
    },
    {
      maqamCarId: 'M4',
      maqamCarName: 'Changan Alsvin 2025',
      maqamYear: '2025',
      maqamCategory: 'اقتصادية',
      rgCarId: 'R4',
      rgCarName: 'شانجان السفن 2025',
      rgYear: '2025',
      rgCategory: 'اقتصادية',
      confirmed: false,
      confidenceScore: 88,
      matchReason: 'draft',
      updatedAt: new Date().toISOString(),
    },
  ];

  const evaluated = evaluateCarMappings(maqamCars, rgCars, existing, DEFAULT_SYNONYMS);
  const byId = new Map(evaluated.map((e) => [e.maqamCar.id, e]));

  assert.equal(byId.get('M1')?.status, 'Conflict');
  assert.equal(byId.get('M1')?.allowedForSync, false);
  assert.equal(byId.get('M2')?.status, 'Conflict');
  assert.equal(byId.get('M3')?.status, 'Possible Match');
  assert.equal(byId.get('M3')?.allowedForSync, false);
  assert.equal(byId.get('M4')?.status, 'Needs Review');
  assert.equal(byId.get('M5')?.status, 'Unmatched');

  // Dry run MUST exclude conflicted M1 from updating!
  const dry = computeDryRunPlan({
    maqamInventory: [
      { branchId: 'B1', branchName: 'فرع 1', carId: 'M1', carName: 'Toyota Camry 2026', modelYear: '2026', category: 'سيدان', availableCount: 9 },
    ],
    rgInventory: [
      { branchId: 'RB1', branchName: 'فرع 1', carId: 'R1', carName: 'كامري 2026', modelYear: '2026', category: 'سيدان', availableCount: 2 },
    ],
    branchMappings: [
      { maqamBranchId: 'B1', maqamBranchName: 'فرع 1', rgBranchId: 'RB1', rgBranchName: 'فرع 1', confirmed: true, updatedAt: '' },
    ],
    carMappings: existing,
    rgWriteConfigured: true,
  });
  const m1Plan = dry.find((d) => d.maqamCarId === 'M1');
  assert.equal(m1Plan?.willUpdate, false);
  assert.equal(m1Plan?.status, 'unmatched_car');
});

test('Phase 5: Inventory Comparison Engine calculates diffs and blocks unconfirmed records', () => {
  const rows = buildInventoryComparisonRows({
    maqamInventory: [
      { branchId: 'B1', branchName: 'مكة', carId: 'C1', carName: 'Camry 2026', modelYear: '2026', category: 'سيدان', availableCount: 7 },
    ],
    rgInventory: [
      { branchId: 'RB1', branchName: 'مكة RG', carId: 'RC1', carName: 'كامري 2026', modelYear: '2026', category: 'سيدان', availableCount: 3 },
    ],
    branchMappings: [
      { maqamBranchId: 'B1', maqamBranchName: 'مكة', rgBranchId: 'RB1', rgBranchName: 'مكة RG', confirmed: true, updatedAt: '' },
    ],
    carMappings: [
      {
        maqamCarId: 'C1',
        maqamCarName: 'Camry 2026',
        maqamYear: '2026',
        maqamCategory: 'سيدان',
        rgCarId: 'RC1',
        rgCarName: 'كامري 2026',
        rgYear: '2026',
        rgCategory: 'سيدان',
        confirmed: true,
        confidenceScore: 99,
        matchReason: 'confirmed',
        updatedAt: '',
      },
    ],
    rgWriteConfigured: true,
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].sourceStock, 7);
  assert.equal(rows[0].targetStock, 3);
  assert.equal(rows[0].stockDiff, 4);
  assert.equal(rows[0].mappingStatus, 'Matched');
  assert.equal(rows[0].proposedAction, 'update');
});

test('Phase 6: Auth Manager catches malformed tokens and never leaks raw secrets in status snapshot', () => {
  const dupBearer = validateTokenFormat('Bearer eyJhbGciOiJIUzI1NiJ9.abc.def', 'bearer');
  assert.equal(dupBearer.valid, false);
  assert.match(dupBearer.warning || '', /Bearer/);

  const badJwt = validateTokenFormat('eyJhbGciOiJIUzI1NiJ9.onlytwoparts', 'bearer');
  assert.equal(badJwt.valid, false);

  const secretToken = 'SUPER_SECRET_LIVE_TOKEN_987654321';
  const snap = setRuntimePlatformCredentials('unit-test-scope', 'rentalgate', {
    authScheme: 'x-api-key',
    token: secretToken,
  });
  assert.equal(snap.configured, true);
  assert.equal(snap.credentialSource, 'encrypted_vault');
  assert.equal(snap.encryptedAtRest, true);
  assert.equal(JSON.stringify(snap).includes(secretToken), false);

  // Clean up test scope
  const cleared = setRuntimePlatformCredentials('unit-test-scope', 'rentalgate', {
    authScheme: 'unverified',
    clearSecrets: true,
  });
  assert.equal(cleared.credentialSource, 'none');
  assert.equal(getPlatformAuthStatus('unit-test-scope', 'rentalgate').configured, false);
});

test('Phase 2, 3 & 8: Paginated platform puller reads ALL pages, records fieldProvenance, and preserves data on API error', async () => {
  const mockPages = [
    {
      content: [
        {
          carId: 'C100',
          nameAr: 'تويوتا كامري 2026',
          brand: 'Toyota',
          model: 'Camry',
          year: '2026',
          branchId: 'BR-1',
          branchName: 'فرع مكة',
          availableCount: 5,
          dailyPrice: 240,
        },
      ],
      totalPages: 2,
      last: false,
    },
    {
      content: [
        {
          carId: 'C101',
          nameAr: 'هيونداي إلنترا 2025',
          brand: 'Hyundai',
          model: 'Elantra',
          year: '2025',
          branchId: 'BR-2',
          branchName: 'فرع جدة',
          availableCount: 3,
          dailyPrice: 165,
        },
      ],
      totalPages: 2,
      last: true,
    },
  ];

  let calls = 0;
  const okFetch = (async (input: string | URL | Request) => {
    const u = new URL(String(input));
    const page = Number(u.searchParams.get('page') || 0);
    calls++;
    return new Response(JSON.stringify(mockPages[page]), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  const res = await pullPlatformCatalogReadOnly({
    service: 'maqam',
    baseUrl: 'https://elmakam.net/api',
    carsPath: '/cars/admin-filter/availability-count',
    auth: { scheme: 'bearer', token: 'valid_token_abc123' },
    fetchImpl: okFetch,
  });

  assert.equal(res.ok, true);
  assert.equal(calls, 2);
  assert.equal(res.pagesFetched, 2);
  assert.equal(res.cars.length, 2);
  assert.equal(res.branches.length, 2);
  assert.equal(res.cars[0].fieldProvenance?.dailyPrice, 'dailyPrice');
  assert.equal(res.cars[0].plateNumber, null); // Never invented!

  // Failed API call MUST return preserveExistingData: true
  const failFetch = (async () =>
    new Response(JSON.stringify({ message: 'Access Denied', status: 500 }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;

  const failRes = await pullPlatformCatalogReadOnly({
    service: 'maqam',
    baseUrl: 'https://elmakam.net/api',
    carsPath: '/cars/admin-filter/availability-count',
    auth: { scheme: 'none' },
    fetchImpl: failFetch,
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.preserveExistingData, true);
  assert.equal(failRes.errorCategory, 'auth_error');
});

test('Phase 7 & 8: Incremental filter and Rollback restore oldValue accurately', () => {
  const inv: InventoryRecord[] = [
    { branchId: 'B1', branchName: 'مكة', carId: 'C1', carName: 'Camry', modelYear: '2026', category: 'سيدان', availableCount: 8, updatedAt: '2026-12-16T10:00:00.000Z' },
    { branchId: 'B1', branchName: 'مكة', carId: 'C2', carName: 'Yaris', modelYear: '2025', category: 'اقتصادية', availableCount: 4, updatedAt: '2026-12-16T12:00:00.000Z' },
  ];

  const inc = filterIncrementalInventory(inv, '2026-12-16T11:00:00.000Z');
  assert.equal(inc.mode, 'incremental');
  assert.equal(inc.records.length, 1);
  assert.equal(inc.records[0].carId, 'C2');

  const change: SyncAuditChange = {
    id: 'aud-1',
    runId: 'run-1',
    recordedAt: '2026-12-16T12:05:00.000Z',
    branchId: 'B1',
    branchName: 'مكة',
    carId: 'C1',
    carName: 'Camry',
    oldValue: 2,
    newValue: 8,
    rolledBack: false,
    rolledBackAt: null,
    mode: 'sandbox',
    verifiedByReadBack: true,
  };

  const rolled = applyRollbackToInventory(inv, [change]);
  assert.equal(rolled.restoredCount, 1);
  assert.equal(rolled.restoredInventory.find((i) => i.carId === 'C1')?.availableCount, 2);
  assert.equal(rolled.restoredInventory.find((i) => i.carId === 'C2')?.availableCount, 4);
});

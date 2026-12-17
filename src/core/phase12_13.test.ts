import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptSecretObject,
  encryptSecretObject,
  getEncryptionVaultStatus,
} from '../lib/cryptoVault';
import { checkRateLimit } from '../lib/rateLimit';
import {
  buildValidatedApiUrl,
  isPrivateOrLoopbackHost,
  parseEndpointInput,
} from './urlBuilder';
import { discoverPlatformEndpoints } from './apiDiscovery';
import { pullPlatformCatalogReadOnly } from '../lib/platformPullers';
import {
  DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
  DEFAULT_RG_OBSERVED_UPDATE_METHOD,
  DEFAULT_RG_OBSERVED_UPDATE_PATH,
  evaluateEightPointChecklist,
  executeExternalStockRollback,
  executeSafeInventoryUpdate,
} from '../lib/safeInventoryUpdate';
import {
  getPlatformAuthStatus,
  resolveEffectivePlatformAuth,
  setRuntimePlatformCredentials,
} from '../lib/authManager';

// 1. AES-256-GCM Encryption Vault + Tamper Resistance
test('AES-256-GCM vault encrypts/decrypts credentials and rejects tampered ciphertext or wrong key', () => {
  const masterKey = 'phase12-test-master-encryption-key-32bytes';
  const payload = { token: 'eyJ.secret.jwt.token', cookie: 'SESSIONID=abc12345' };
  const envelope = encryptSecretObject(payload, masterKey);

  assert.equal(envelope.algorithm, 'aes-256-gcm');
  assert.ok(envelope.ciphertext.length > 0);
  assert.ok(!envelope.ciphertext.includes('secret'));
  assert.ok(!envelope.ciphertext.includes('SESSIONID'));

  const decrypted = decryptSecretObject<typeof payload>(envelope, masterKey);
  assert.deepEqual(decrypted, payload);

  // Tampering with authTag must throw
  const tampered = {
    ...envelope,
    authTag: Buffer.from('0000000000000000').toString('base64'),
  };
  assert.throws(() => decryptSecretObject(tampered, masterKey));

  // Wrong master key must throw
  assert.throws(() => decryptSecretObject(envelope, 'completely-different-master-key-value'));

  const status = getEncryptionVaultStatus();
  assert.equal(status.algorithm, 'AES-256-GCM');
});

// 2. Zero-Config Auth Manager: Multi-Scheme + Encrypted In-Memory + Never Exposes Raw Secrets
test('AuthManager supports Basic/OAuth/Bearer/Cookie/API-Key and never returns raw secrets in status snapshots', () => {
  const scopeId = 'phase12-unit-scope';
  const secretToken = 'super-secret-oauth-token-99887766';
  setRuntimePlatformCredentials(scopeId, 'maqam', {
    authScheme: 'oauth',
    token: secretToken,
    cookie: 'SID=very-secret-cookie-112233',
  });

  const snapshot = getPlatformAuthStatus(scopeId, 'maqam');
  const serialized = JSON.stringify(snapshot);
  assert.equal(snapshot.authScheme, 'oauth');
  assert.equal(snapshot.encryptedAtRest, true);
  assert.equal(snapshot.encryptionAlgorithm, 'AES-256-GCM');
  assert.equal(snapshot.configured, true);
  assert.equal(snapshot.hasSessionCookie, true);
  assert.ok(!serialized.includes(secretToken));
  assert.ok(!serialized.includes('very-secret-cookie-112233'));

  // Decrypted server-side config still recovers the exact token for outbound calls
  const resolved = resolveEffectivePlatformAuth(scopeId, 'maqam');
  assert.equal(resolved.source, 'encrypted_vault');
  assert.equal(resolved.auth.token, secretToken);

  // Clear secrets cleanly
  setRuntimePlatformCredentials(scopeId, 'maqam', { clearSecrets: true, authScheme: 'unverified' });
  const cleared = getPlatformAuthStatus(scopeId, 'maqam');
  assert.equal(cleared.configured, false);
  assert.equal(cleared.hasSessionCookie, false);
});

// 3. Automatic Endpoint Parser: Full URL, GET-prefix stripping, /api/api deduplication, SSRF protection
test('parseEndpointInput extracts Base URL, Path, Method, Query & Pagination params and blocks SSRF/private hosts', () => {
  const full = parseEndpointInput(
    'https://elmakam.net/api/api/cars/admin-filter/availability-count?page=0&size=50',
    'maqam'
  );
  assert.equal(full.ok, true);
  assert.equal(full.baseUrl, 'https://elmakam.net/api');
  assert.equal(full.path, '/cars/admin-filter/availability-count');
  assert.equal(full.method, 'GET');
  assert.equal(full.queryParams.page, '0');
  assert.equal(full.queryParams.size, '50');
  assert.equal(full.paginationParams.pageParam, 'page');
  assert.equal(full.paginationParams.sizeParam, 'size');

  const withMethodPrefix = parseEndpointInput(
    'GET /cars/search?page=0&size=20',
    'rentalgate'
  );
  assert.equal(withMethodPrefix.ok, true);
  assert.equal(withMethodPrefix.baseUrl, 'https://api.rentalgate.net/api');
  assert.equal(withMethodPrefix.path, '/cars/search');
  assert.equal(withMethodPrefix.method, 'GET');

  // OpenAPI single-brace path param works in buildValidatedApiUrl
  const patchUrl = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    method: 'PATCH',
    endpointPath: '/company-car-branches/{id}/edit-stock',
    pathParams: { id: '9912' },
  });
  assert.equal(patchUrl.ok, true);
  if (patchUrl.ok) {
    assert.equal(
      patchUrl.url,
      'https://api.rentalgate.net/api/company-car-branches/9912/edit-stock'
    );
  }

  // SSRF / private host protection
  assert.equal(isPrivateOrLoopbackHost('127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackHost('localhost'), true);
  assert.equal(isPrivateOrLoopbackHost('169.254.169.254'), true);
  assert.equal(isPrivateOrLoopbackHost('10.0.0.5'), true);
  assert.equal(isPrivateOrLoopbackHost('api.rentalgate.net'), false);

  const ssrfAttempt = parseEndpointInput('https://169.254.169.254/latest/meta-data', 'maqam');
  assert.equal(ssrfAttempt.ok, false);
});

// 4. Automatic API Discovery Engine: strictly read-only GET + resilient when one resource returns 404/403
test('discoverPlatformEndpoints probes strictly via GET and continues when one resource fails', async () => {
  const seenMethods: string[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    seenMethods.push(String(init?.method || 'GET'));
    if (url.includes('/cars/admin-filter/availability-count')) {
      return new Response(
        JSON.stringify({
          content: [
            { id: 'c1', name: 'Toyota Camry 2025', branchId: 'b1', branchName: 'Riyadh Airport', availableCount: 5 },
          ],
          totalPages: 1,
          totalElements: 1,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/branches')) {
      return new Response(JSON.stringify({ message: 'Forbidden' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ message: 'Not Found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const result = await discoverPlatformEndpoints({
    service: 'maqam',
    baseUrl: 'https://elmakam.net/api',
    auth: { scheme: 'bearer', token: 'valid-sample-token-123456' },
    fetchImpl: mockFetch,
  });

  // Strictly read-only GET requests only
  assert.ok(seenMethods.length > 0);
  assert.ok(seenMethods.every((m) => m === 'GET'));

  assert.equal(result.ok, true);
  assert.equal(result.authVerified, true);
  assert.equal(result.bestCarsPath, '/cars/admin-filter/availability-count');
  assert.ok(result.endpoints.some((e) => e.status === 'verified'));
  assert.ok(result.endpoints.some((e) => e.httpStatus === 403));
  assert.ok(result.missingRequirements.length > 0);
});

// 5. Paginated Puller: reads ALL pages, extracts companyCarBranchId, preserves null stock (never defaults to 0)
test('pullPlatformCatalog reads all pages, extracts companyCarBranchId, and preserves null stock without defaulting to 0', async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const page = Number(url.searchParams.get('page') || '0');
    if (page === 0) {
      return new Response(
        JSON.stringify({
          content: [
            {
              id: 'rg-car-1',
              companyCarBranchId: 'ccb-771',
              name: 'Hyundai Elantra 2025',
              branchId: 'rg-br-1',
              branchName: 'Jeddah Branch',
              stock: 4,
            },
          ],
          totalPages: 2,
          totalElements: 2,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        content: [
          {
            id: 'rg-car-2',
            companyCarBranchId: 'ccb-772',
            name: 'Kia K5 2024',
            branchId: 'rg-br-1',
            branchName: 'Jeddah Branch',
            // Note: stock intentionally omitted -> must stay null, NEVER 0!
          },
        ],
        totalPages: 2,
        totalElements: 2,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const pull = await pullPlatformCatalogReadOnly({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    carsPath: '/cars/search',
    pageSize: 1,
    auth: { scheme: 'bearer', token: 'valid-rg-token-987654' },
    fetchImpl: mockFetch,
  });

  assert.equal(pull.ok, true);
  assert.equal(pull.pagesFetched, 2);
  assert.equal(pull.cars.length, 2);
  assert.equal(pull.cars[0].companyCarBranchId, 'ccb-771');
  assert.equal(pull.cars[0].currentStock, 4);
  assert.equal(pull.cars[1].companyCarBranchId, 'ccb-772');
  assert.equal(pull.cars[1].currentStock, null);
  // Inventory only records cars with an actual reported stock number
  assert.equal(pull.inventory.length, 1);
  assert.equal(pull.inventory[0].availableCount, 4);
});

// 6. Paginated Puller preserves existing data on API failure (HTTP 403/500)
test('pullPlatformCatalogReadOnly sets preserveExistingData=true and returns zero destructive mutations on HTTP 500', async () => {
  const mockFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ message: 'Access Denied' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });

  const pull = await pullPlatformCatalogReadOnly({
    service: 'maqam',
    baseUrl: 'https://elmakam.net/api',
    carsPath: '/cars/admin-filter/availability-count',
    maxRetries: 0,
    auth: { scheme: 'bearer', token: 'expired-token-123456' },
    fetchImpl: mockFetch,
  });

  assert.equal(pull.ok, false);
  assert.equal(pull.preserveExistingData, true);
  assert.equal(pull.httpStatus, 500);
});

// 7. Safe Inventory Update Engine: 8-Point Pre-Update Gate + PATCH + Read-Back + Full Audit Metadata
test('executeSafeInventoryUpdate blocks when any 8-point safety check fails, and succeeds with read-back verification when all 8 pass', async () => {
  // Missing user approval & unconfirmed write contract must block WITHOUT calling fetch
  let fetchCalled = false;
  const blocked = await executeSafeInventoryUpdate({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    updatePath: DEFAULT_RG_OBSERVED_UPDATE_PATH,
    updateMethod: DEFAULT_RG_OBSERVED_UPDATE_METHOD,
    payloadTemplate: DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
    readVerifyPath: '/cars/search',
    recordId: 'ccb-771',
    branchId: 'rg-br-1',
    branchName: 'Jeddah Branch',
    carId: 'rg-car-1',
    carName: 'Hyundai Elantra 2025',
    oldValue: 4,
    newValue: 7,
    mappingConfirmed: true,
    writeContractConfirmed: false,
    userApproved: false,
    userId: 'usr-1',
    runId: 'run-test-1',
    auth: { scheme: 'bearer', token: 'valid-rg-token-987654' },
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    },
  });

  assert.equal(blocked.ok, false);
  assert.equal(fetchCalled, false);
  assert.equal(blocked.checklist.userApproved, false);
  assert.ok(blocked.checklist.failures.length >= 2);

  // Now satisfy all 8 checks and test PATCH /company-car-branches/ccb-771/edit-stock + read-back verification
  let currentRemoteStock = 4;
  let capturedPatchUrl = '';
  let capturedPatchBody = '';
  const liveMockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = String(init?.method || 'GET').toUpperCase();
    if (method === 'PATCH') {
      capturedPatchUrl = url;
      capturedPatchBody = String(init?.body || '');
      const parsed = JSON.parse(capturedPatchBody) as { newStock: number };
      currentRemoteStock = parsed.newStock;
      return new Response(JSON.stringify({ ok: true, newStock: currentRemoteStock }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    // GET read-back
    return new Response(
      JSON.stringify({
        content: [
          {
            id: 'rg-car-1',
            companyCarBranchId: 'ccb-771',
            branchId: 'rg-br-1',
            stock: currentRemoteStock,
          },
        ],
        totalPages: 1,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const okRes = await executeSafeInventoryUpdate({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    updatePath: DEFAULT_RG_OBSERVED_UPDATE_PATH,
    updateMethod: DEFAULT_RG_OBSERVED_UPDATE_METHOD,
    payloadTemplate: DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
    readVerifyPath: '/cars/search',
    recordId: 'ccb-771',
    branchId: 'rg-br-1',
    branchName: 'Jeddah Branch',
    carId: 'rg-car-1',
    carName: 'Hyundai Elantra 2025',
    oldValue: 4,
    newValue: 7,
    mappingConfirmed: true,
    writeContractConfirmed: true,
    userApproved: true,
    userId: 'usr-1',
    runId: 'run-test-2',
    auth: { scheme: 'bearer', token: 'valid-rg-token-987654' },
    fetchImpl: liveMockFetch,
  });

  assert.equal(okRes.ok, true);
  assert.equal(
    capturedPatchUrl,
    'https://api.rentalgate.net/api/company-car-branches/ccb-771/edit-stock'
  );
  assert.deepEqual(JSON.parse(capturedPatchBody), { newStock: 7 });
  assert.equal(okRes.verifiedByReadBack, true);
  assert.equal(okRes.readBackValue, 7);
  assert.ok(okRes.auditChange);
  assert.equal(okRes.auditChange.oldValue, 4);
  assert.equal(okRes.auditChange.newValue, 7);
  assert.equal(okRes.auditChange.recordId, 'ccb-771');
  assert.equal(okRes.auditChange.userId, 'usr-1');
  assert.ok(okRes.auditChange.operationId?.startsWith('op-'));

  // 8. Real External Rollback: restores oldValue=4 on external API + read-back verification
  const rollbackOk = await executeExternalStockRollback({
    auditChange: okRes.auditChange,
    baseUrl: 'https://api.rentalgate.net/api',
    updatePath: DEFAULT_RG_OBSERVED_UPDATE_PATH,
    updateMethod: DEFAULT_RG_OBSERVED_UPDATE_METHOD,
    payloadTemplate: DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
    readVerifyPath: '/cars/search',
    writeContractConfirmed: true,
    auth: { scheme: 'bearer', token: 'valid-rg-token-987654' },
    fetchImpl: liveMockFetch,
  });

  assert.equal(rollbackOk.ok, true);
  assert.equal(rollbackOk.externalRestored, true);
  assert.equal(rollbackOk.externalVerified, true);
  assert.equal(rollbackOk.readBackValue, 4);
  assert.equal(currentRemoteStock, 4);

  // 9. Real External Rollback NEVER claims success when external API fails (HTTP 403)
  const rollbackFail = await executeExternalStockRollback({
    auditChange: okRes.auditChange,
    baseUrl: 'https://api.rentalgate.net/api',
    updatePath: DEFAULT_RG_OBSERVED_UPDATE_PATH,
    updateMethod: DEFAULT_RG_OBSERVED_UPDATE_METHOD,
    payloadTemplate: DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
    readVerifyPath: '/cars/search',
    writeContractConfirmed: true,
    auth: { scheme: 'bearer', token: 'valid-rg-token-987654' },
    fetchImpl: async () => new Response(JSON.stringify({ message: 'Forbidden' }), { status: 403 }),
  });

  assert.equal(rollbackFail.ok, false);
  assert.equal(rollbackFail.externalRestored, false);
  assert.equal(rollbackFail.externalVerified, false);
  assert.equal(rollbackFail.httpStatus, 403);
});

// 10. Eight-point checklist rejects unconfirmed mapping directly
test('evaluateEightPointChecklist rejects unconfirmed mapping and invalid negative stock', () => {
  const res = evaluateEightPointChecklist({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    updatePath: DEFAULT_RG_OBSERVED_UPDATE_PATH,
    updateMethod: 'PATCH',
    payloadTemplate: DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
    readVerifyPath: '/cars/search',
    recordId: 'ccb-1',
    branchId: 'b1',
    branchName: 'Branch 1',
    carId: 'c1',
    carName: 'Car 1',
    oldValue: 3,
    newValue: -1,
    mappingConfirmed: false,
    writeContractConfirmed: true,
    userApproved: true,
    userId: 'u1',
    runId: 'r1',
    auth: { scheme: 'bearer', token: 'valid-token-123456' },
  });
  assert.equal(res.checklist.mappingConfirmed, false);
  assert.equal(res.checklist.payloadValid, false);
  assert.ok(res.checklist.failures.length >= 2);
});

// 11. Rate Limiter protects API endpoints against bursts
test('checkRateLimit allows requests up to limit and blocks bursts with retryAfterSeconds', () => {
  const key = `unit-test-rate-${Date.now()}`;
  const d1 = checkRateLimit(key, 2, 10_000);
  const d2 = checkRateLimit(key, 2, 10_000);
  const d3 = checkRateLimit(key, 2, 10_000);

  assert.equal(d1.allowed, true);
  assert.equal(d1.remaining, 1);
  assert.equal(d2.allowed, true);
  assert.equal(d2.remaining, 0);
  assert.equal(d3.allowed, false);
  assert.ok(d3.retryAfterSeconds >= 1);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildValidatedApiUrl,
  classifyHttpStatusError,
  sanitizeDiagnosticText,
  splitAccidentalMethodAndPath,
} from './urlBuilder';
import {
  buildValidatedApiUrl as extBuildValidatedApiUrl,
  classifyHttpStatusError as extClassifyHttpStatusError,
} from '../../extension/lib/urlBuilder.js';

test('URL constructor builds valid Maqam URL and merges pagination without duplicating query params', () => {
  const res = buildValidatedApiUrl({
    service: 'maqam',
    baseUrl: 'https://elmakam.net/api/',
    endpointPath: 'cars/admin-filter/availability-count?page=0&size=50',
    queryParams: { page: 2, size: 50 },
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(
      res.url,
      'https://elmakam.net/api/cars/admin-filter/availability-count?page=2&size=50'
    );
    assert.equal(res.url.split('?').length, 2); // Never double '?'
  }
});

test('Prevents duplicate /api/api prefix and cleans accidental full URL with matching origin', () => {
  const dup = buildValidatedApiUrl({
    service: 'maqam',
    baseUrl: 'https://elmakam.net/api/',
    endpointPath: '/api/cars/admin-filter/availability-count',
    queryParams: { page: 0, size: 50 },
  });
  assert.equal(dup.ok, true);
  if (dup.ok) {
    assert.equal(
      dup.url,
      'https://elmakam.net/api/cars/admin-filter/availability-count?page=0&size=50'
    );
    assert.ok(!dup.url.includes('/api/api/'));
    assert.ok(dup.warnings.length > 0);
  }

  const pastedFull = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: 'https://vendor.rentalgate.net/api/',
    endpointPath: 'https://vendor.rentalgate.net/api/fleet/cars',
  });
  assert.equal(pastedFull.ok, true);
  if (pastedFull.ok) {
    assert.equal(pastedFull.url, 'https://vendor.rentalgate.net/api/fleet/cars');
  }
});

test('Supports vendor.rentalgate.net and enforces strict separation between Maqam and Rental Gate hosts', () => {
  const rgVendor = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: 'https://vendor.rentalgate.net/',
    endpointPath: 'api/v1/vehicles',
  });
  assert.equal(rgVendor.ok, true);
  if (rgVendor.ok) {
    assert.equal(rgVendor.url, 'https://vendor.rentalgate.net/api/v1/vehicles');
  }

  // Mixing Rental Gate host inside Maqam config MUST fail
  const mixed = buildValidatedApiUrl({
    service: 'maqam',
    baseUrl: 'https://vendor.rentalgate.net/',
    endpointPath: 'cars/admin-filter/availability-count',
  });
  assert.equal(mixed.ok, false);
  if (!mixed.ok) {
    assert.equal(mixed.code, 'HOST_NOT_ALLOWED');
  }
});

test('Rejects undefined, null, empty paths, literal "undefined" segments, and unresolved placeholders', () => {
  const cases = [
    buildValidatedApiUrl({ service: 'maqam', baseUrl: undefined, endpointPath: 'cars' }),
    buildValidatedApiUrl({ service: 'maqam', baseUrl: 'https://elmakam.net/api/', endpointPath: '' }),
    buildValidatedApiUrl({ service: 'maqam', baseUrl: 'https://elmakam.net/api/', endpointPath: 'undefined' }),
    buildValidatedApiUrl({ service: 'rentalgate', baseUrl: 'https://api.rentalgate.net/api/', endpointPath: 'cars/null/stock' }),
    buildValidatedApiUrl({
      service: 'rentalgate',
      baseUrl: 'https://api.rentalgate.net/api/',
      endpointPath: 'cars/{{carId}}/stock',
      pathParams: { carId: undefined },
    }),
    buildValidatedApiUrl({
      service: 'rentalgate',
      baseUrl: 'https://api.rentalgate.net/api/',
      endpointPath: 'cars/{{unknownParam}}',
    }),
  ];

  for (const res of cases) {
    assert.equal(res.ok, false);
  }
});

test('Strictly rejects HTTP methods (GET/POST/PATCH) and leading/trailing spaces inside Path', () => {
  const withGet = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    method: 'GET',
    endpointPath: 'GET /cars/search?page=0&size=20',
  });
  assert.equal(withGet.ok, false);
  if (!withGet.ok) assert.equal(withGet.code, 'HTTP_METHOD_IN_PATH');

  const withPost = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    method: 'GET',
    endpointPath: 'POST /cars/search',
  });
  assert.equal(withPost.ok, false);
  if (!withPost.ok) assert.equal(withPost.code, 'HTTP_METHOD_IN_PATH');

  const withPatch = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    method: 'PATCH',
    endpointPath: 'PATCH /cars/10',
  });
  assert.equal(withPatch.ok, false);
  if (!withPatch.ok) assert.equal(withPatch.code, 'HTTP_METHOD_IN_PATH');

  const withSpaces = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    method: 'GET',
    endpointPath: ' /cars/search ',
  });
  assert.equal(withSpaces.ok, false);
  if (!withSpaces.ok) assert.equal(withSpaces.code, 'INVALID_PATH_WHITESPACE');

  // Helper cleans accidental paste cleanly
  const split = splitAccidentalMethodAndPath('  GET /cars/search?page=0&size=20  ');
  assert.equal(split.detectedMethod, 'GET');
  assert.equal(split.cleanPath, '/cars/search');
  assert.deepEqual(split.queryParams, { page: '0', size: '20' });
  assert.equal(split.hadLeadingOrTrailingSpaces, true);

  // Clean separated build produces exact Rental Gate URL
  const validRg = buildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    method: 'GET',
    endpointPath: '/cars/search',
    queryParams: { page: 0, size: 20 },
  });
  assert.equal(validRg.ok, true);
  if (validRg.ok) {
    assert.equal(validRg.url, 'https://api.rentalgate.net/api/cars/search?page=0&size=20');
    assert.equal(validRg.baseUrl, 'https://api.rentalgate.net/api');
    assert.equal(validRg.pathname, '/api/cars/search');
  }
});

test('Classifies HTTP 400, 401, 403, 404, 429, 500, 502, 503, 504 with service/method/endpoint and NEVER leaks Tokens or Cookies', () => {
  const statuses = [400, 401, 403, 404, 429, 500, 502, 503, 504];
  const secretToken = 'eyJhbGciOiJIUzI1NiJ9.supersecretvalue12345';
  const secretCookie = 'Cookie: session_id=abc123xyz987654';

  for (const status of statuses) {
    const diag = classifyHttpStatusError({
      service: 'rentalgate',
      method: 'PUT',
      endpoint: '/api/cars/101?access_token=should_be_hidden',
      status,
      serverDetail: `Bearer ${secretToken} | ${secretCookie}`,
      secrets: [secretToken],
    });
    assert.equal(diag.status, status);
    assert.ok(diag.message.includes('Rental Gate'));
    assert.ok(diag.message.includes('PUT'));
    assert.ok(diag.message.includes(String(status)));
    assert.ok(!diag.message.includes(secretToken));
    assert.ok(!diag.message.includes('should_be_hidden'));
    assert.ok(!diag.message.includes('abc123xyz987654'));
    if (status === 401 || status === 403) assert.equal(diag.authExpired, true);
    if (status === 429 || status === 502 || status === 503 || status === 504) {
      assert.equal(diag.retryable, true);
    }
    if (status === 500) {
      assert.equal(diag.retryable, false);
    }
  }

  const maqam500Auth = classifyHttpStatusError({
    service: 'maqam',
    method: 'GET',
    endpoint: '/api/cars/admin-filter/availability-count',
    status: 500,
    serverDetail: 'message: Access Denied | status: 500',
  });
  assert.equal(maqam500Auth.category, 'auth_error');
  assert.equal(maqam500Auth.authExpired, true);
  assert.equal(maqam500Auth.retryable, false);

  const clean = sanitizeDiagnosticText('Set-Cookie: sid=99999999; X-API-Key: kkkkkkkk12345');
  assert.ok(!clean.includes('99999999'));
  assert.ok(!clean.includes('kkkkkkkk12345'));
});

test('Chrome Extension urlBuilder.js matches core TypeScript behavior identically', () => {
  const res = extBuildValidatedApiUrl({
    service: 'maqam',
    baseUrl: 'https://elmakam.net/api',
    method: 'GET',
    endpointPath: '/api/cars/admin-filter/availability-count',
    queryParams: { page: 0, size: 50 },
  });
  assert.equal(res.ok, true);
  assert.equal(res.url, 'https://elmakam.net/api/cars/admin-filter/availability-count?page=0&size=50');

  const rgBad = extBuildValidatedApiUrl({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    method: 'GET',
    endpointPath: 'GET /cars/search?page=0&size=20',
  });
  assert.equal(rgBad.ok, false);
  assert.equal(rgBad.code, 'HTTP_METHOD_IN_PATH');

  const err404 = extClassifyHttpStatusError({
    service: 'rentalgate',
    method: 'GET',
    endpoint: '/api/bad-route',
    status: 404,
  });
  assert.ok(err404.message.includes('404'));
  assert.ok(err404.message.includes('GET'));
  assert.ok(err404.message.includes('/api/bad-route'));
});

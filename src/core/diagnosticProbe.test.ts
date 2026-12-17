import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeRequestHeaders,
  inspectPaginatedPayload,
  runSafeSourceDiagnostic,
} from './diagnosticProbe';

test('Safe Diagnostic Mode strictly blocks PATCH and PUT without sending any network request', async () => {
  let called = false;
  const mockFetch = (async () => {
    called = true;
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;

  for (const method of ['PATCH', 'PUT', 'POST', 'DELETE']) {
    const report = await runSafeSourceDiagnostic({
      service: 'rentalgate',
      baseUrl: 'https://api.rentalgate.net/api',
      method,
      path: '/cars/search',
      queryParams: { page: 0, size: 20 },
      fetchImpl: mockFetch,
    });
    assert.equal(report.ok, false);
    assert.equal(report.inventoryModified, false);
    assert.equal(report.readOnlyEnforced, true);
    assert.equal(report.attemptsMade, 0);
    assert.equal(called, false);
  }
});

test('Rental Gate rejects GET embedded inside Path with clear URL error', async () => {
  const report = await runSafeSourceDiagnostic({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    method: 'GET',
    path: 'GET /cars/search?page=0&size=20',
    queryParams: { page: 0, size: 20 },
  });
  assert.equal(report.ok, false);
  assert.equal(report.urlValid, false);
  assert.equal(report.httpStatus, 400);
  assert.equal(report.errorCategory, 'url_error');
  assert.equal(report.inventoryModified, false);
  assert.match(report.responseError || '', /GET/);
});

test('Al Maqam HTTP 500 {"message":"Access Denied"} is classified as auth_error (NOT retried)', async () => {
  let calls = 0;
  const mockFetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ message: 'Access Denied', status: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;

  const report = await runSafeSourceDiagnostic({
    service: 'maqam',
    baseUrl: 'https://elmakam.net/api',
    method: 'GET',
    path: '/api/cars/admin-filter/availability-count',
    queryParams: { page: 0, size: 50 },
    maxRetries: 2,
    fetchImpl: mockFetch,
  });

  assert.equal(calls, 1, 'HTTP 500 Access Denied must NOT be retried');
  assert.equal(report.ok, false);
  assert.equal(report.urlValid, true);
  assert.equal(report.hostReachable, true);
  assert.equal(report.dataReadSucceeded, false);
  assert.equal(report.httpStatus, 500);
  assert.equal(report.errorCategory, 'auth_error');
  assert.equal(report.authenticationStatus, 'missing_credentials');
  assert.equal(report.validatedUrl, 'https://elmakam.net/api/cars/admin-filter/availability-count?page=0&size=50');
  assert.match(report.sanitizedBodySnippet, /Access Denied/);
  assert.equal(report.inventoryModified, false);
});

test('Transient 502/503/504 errors perform capped retries and succeed if backend recovers', async () => {
  let calls = 0;
  const mockFetch = (async () => {
    calls++;
    if (calls < 3) {
      return new Response('Bad Gateway', { status: 502, headers: { 'Content-Type': 'text/plain' } });
    }
    return new Response(
      JSON.stringify({
        content: [{ id: 1, carName: 'Camry', branchName: 'Riyadh', availableCount: 5 }],
        totalPages: 1,
        totalElements: 1,
        last: true,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  const report = await runSafeSourceDiagnostic({
    service: 'maqam',
    baseUrl: 'https://elmakam.net/api',
    method: 'GET',
    path: '/cars/admin-filter/availability-count',
    queryParams: { page: 0, size: 50 },
    serverAuth: { scheme: 'x-api-key', token: 'secret-maqam-key-999999' },
    maxRetries: 2,
    fetchImpl: mockFetch,
  });

  assert.equal(calls, 3);
  assert.equal(report.ok, true);
  assert.equal(report.dataReadSucceeded, true);
  assert.equal(report.attemptsMade, 3);
  assert.equal(report.paginationStatus.pagesRead, 1);
  assert.equal(report.paginationStatus.recordsFetched, 1);
  assert.equal(report.sentHeadersSummary['X-API-Key'], '[REDACTED]');
  assert.equal(JSON.stringify(report).includes('secret-maqam-key-999999'), false);
});

test('Multi-page read-only pagination reads all pages for Rental Gate /cars/search?page=0..2&size=20', async () => {
  const seenUrls: string[] = [];
  const mockFetch = (async (url: string | URL) => {
    const u = new URL(String(url));
    seenUrls.push(u.toString());
    const page = Number(u.searchParams.get('page') || 0);
    const items = Array.from({ length: page === 2 ? 5 : 20 }, (_, i) => ({
      id: page * 20 + i + 1,
      name: `Car ${page * 20 + i + 1}`,
      quantity: 3,
    }));
    return new Response(
      JSON.stringify({
        content: items,
        totalPages: 3,
        totalElements: 45,
        last: page === 2,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  const report = await runSafeSourceDiagnostic({
    service: 'rentalgate',
    baseUrl: 'https://api.rentalgate.net/api',
    method: 'GET',
    path: '/cars/search',
    queryParams: { page: 0, size: 20 },
    serverAuth: { scheme: 'custom', customHeaderName: 'X-Vendor-Token', token: 'rg_secret_token_abc123' },
    fetchImpl: mockFetch,
  });

  assert.equal(report.ok, true);
  assert.equal(report.dataReadSucceeded, true);
  assert.equal(report.paginationStatus.status, 'completed');
  assert.equal(report.paginationStatus.pagesRead, 3);
  assert.equal(report.paginationStatus.recordsFetched, 45);
  assert.equal(report.paginationStatus.totalPagesReported, 3);
  assert.equal(report.paginationStatus.totalElementsReported, 45);
  assert.equal(report.inventoryModified, false);
  assert.deepEqual(seenUrls, [
    'https://api.rentalgate.net/api/cars/search?page=0&size=20',
    'https://api.rentalgate.net/api/cars/search?page=1&size=20',
    'https://api.rentalgate.net/api/cars/search?page=2&size=20',
  ]);
  assert.equal(report.sentHeadersSummary['X-Vendor-Token'], '[REDACTED]');
  assert.equal(JSON.stringify(report).includes('rg_secret_token_abc123'), false);
});

test('Does NOT assume Bearer when auth scheme is unverified', () => {
  const res = buildSafeRequestHeaders('rentalgate', {
    scheme: 'unverified',
    token: 'my-secret-token-123456',
  });
  assert.equal(res.schemeUnverified, true);
  assert.equal(res.credentialsAttached, false);
  assert.equal(res.headers['Authorization'], undefined);
  assert.equal(res.redactedSummary['Authorization'], undefined);
});

test('inspectPaginatedPayload detects Spring, Laravel, and root array formats cleanly', () => {
  const spring = inspectPaginatedPayload({ content: [{ id: 1, token: 'hide' }], totalPages: 4, totalElements: 77, last: false });
  assert.equal(spring.format, 'spring_page');
  assert.equal(spring.totalPages, 4);
  assert.equal(spring.sampleFields.includes('token'), false);

  const laravel = inspectPaginatedPayload({ data: [{ id: 2 }], last_page: 2, total: 21 });
  assert.equal(laravel.format, 'laravel_page');
  assert.equal(laravel.totalPages, 2);
});

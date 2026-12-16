import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertNoExternalApiTokens,
  generateDevicePairingKey,
  hashDeviceKey,
} from './serverStore';

test('assertNoExternalApiTokens rejects payloads containing Maqam or Rental Gate tokens', () => {
  assert.throws(
    () => assertNoExternalApiTokens({ maqamToken: 'secret-123' }),
    /مرفوض أمنياً/
  );
  assert.throws(
    () => assertNoExternalApiTokens({ nested: { rgToken: 'rg-secret-456' } }),
    /مرفوض أمنياً/
  );
  assert.throws(
    () => assertNoExternalApiTokens({ settings: { api_token: 'abc' } }),
    /مرفوض أمنياً/
  );
});

test('assertNoExternalApiTokens allows sanitized mappings and report payloads', () => {
  assert.doesNotThrow(() =>
    assertNoExternalApiTokens({
      branchMappings: [{ maqamBranchId: 'b1', rgBranchId: 'rg-b1', confirmed: true }],
      settings: { displayName: 'مدير العمليات', rgReadPath: 'inventory/cars' },
    })
  );
});

test('generateDevicePairingKey creates mqrg_dev_ key whose SHA-256 hash matches hashDeviceKey', () => {
  const pair = generateDevicePairingKey();
  assert.ok(pair.rawKey.startsWith('mqrg_dev_'));
  assert.equal(pair.hash, hashDeviceKey(pair.rawKey));
  assert.ok(pair.prefix.startsWith('mqrg_dev_'));
  assert.ok(pair.prefix.endsWith('••••'));
});

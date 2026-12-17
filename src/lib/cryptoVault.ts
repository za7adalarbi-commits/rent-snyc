/**
 * Server-Only AES-256-GCM Encryption Vault for Platform Credentials (Phase 12).
 *
 * Security Guarantees:
 * - Uses authenticated encryption (AES-256-GCM) with random 96-bit IV per secret payload.
 * - Master key is loaded ONLY from process.env.CREDENTIALS_ENCRYPTION_KEY (server-side).
 * - In local preview mode when env var is not configured, derives an ephemeral in-memory
 *   32-byte key (never hardcoded, never written to disk, never exposed to client).
 * - Ciphertext envelopes can safely be persisted in Supabase PostgreSQL (RLS-protected)
 *   without ever storing raw API tokens or session cookies in the database.
 */

import crypto from 'node:crypto';

export interface EncryptedEnvelope {
  ciphertext: string; // Base64
  iv: string; // Base64 (12 bytes)
  authTag: string; // Base64 (16 bytes)
  algorithm: 'aes-256-gcm';
  keyVersion: number;
  encryptedAt: string;
}

const globalVault = globalThis as unknown as {
  __ephemeralVaultKey?: Buffer;
};

export function isEncryptionKeyConfiguredInEnv(): boolean {
  const raw = (process.env.CREDENTIALS_ENCRYPTION_KEY || '').trim();
  return raw.length >= 16;
}

function resolveMasterKeyBuffer(overrideSecret?: string): Buffer {
  const envKey = (overrideSecret ?? process.env.CREDENTIALS_ENCRYPTION_KEY ?? '').trim();
  if (envKey.length >= 16) {
    // Derive a fixed 32-byte key deterministically using SHA-256 so hex/base64/passphrase keys all work cleanly
    return crypto.createHash('sha256').update(envKey, 'utf8').digest();
  }
  if (!globalVault.__ephemeralVaultKey) {
    globalVault.__ephemeralVaultKey = crypto.randomBytes(32);
  }
  return globalVault.__ephemeralVaultKey;
}

/**
 * Encrypts a JSON-serializable secret object using AES-256-GCM.
 */
export function encryptSecretObject<T extends object>(
  payload: T,
  overrideSecret?: string
): EncryptedEnvelope {
  const key = resolveMasterKeyBuffer(overrideSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    algorithm: 'aes-256-gcm',
    keyVersion: 1,
    encryptedAt: new Date().toISOString(),
  };
}

/**
 * Decrypts an AES-256-GCM EncryptedEnvelope back into its typed secret object.
 * Throws if the ciphertext or authTag has been tampered with or if the master key differs.
 */
export function decryptSecretObject<T>(
  envelope: EncryptedEnvelope,
  overrideSecret?: string
): T {
  if (!envelope || envelope.algorithm !== 'aes-256-gcm') {
    throw new Error('خوارزمية التشفير غير مدعومة أو غلاف البيانات تالف.');
  }
  const key = resolveMasterKeyBuffer(overrideSecret);
  const iv = Buffer.from(envelope.iv, 'base64');
  const authTag = Buffer.from(envelope.authTag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

export function getEncryptionVaultStatus(): {
  algorithm: 'AES-256-GCM';
  keySource: 'env_master_key' | 'ephemeral_memory';
  configuredInEnv: boolean;
  keyVersion: number;
} {
  const configuredInEnv = isEncryptionKeyConfiguredInEnv();
  return {
    algorithm: 'AES-256-GCM',
    keySource: configuredInEnv ? 'env_master_key' : 'ephemeral_memory',
    configuredInEnv,
    keyVersion: 1,
  };
}

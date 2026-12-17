/**
 * Phase 6 & 12: Independent Server-Only Encrypted Authentication Manager
 * for Al Maqam & Rental Gate.
 *
 * Security Guarantees:
 * - Zero-Config Dashboard Credentials: saved once via dashboard, encrypted at rest using
 *   AES-256-GCM (CREDENTIALS_ENCRYPTION_KEY on server) into memory AND Supabase
 *   `platform_credentials_encrypted` (RLS-protected, ZERO plaintext tokens in DB).
 * - Supports Bearer, Basic, Token, X-API-Key, Custom Header, Session Cookie, OAuth, and Raw Authorization.
 * - Never assumes Bearer unless explicitly selected by admin or env var.
 * - Validates token hygiene before sending (catches duplicate "Bearer " prefix, stray quotes,
 *   newlines, and malformed JWT structure that cause HTTP 401 Token is malformed).
 * - Raw tokens & cookies NEVER leave the server, NEVER appear in responses or logs.
 */

import type {
  AuthScheme as CoreAuthScheme,
  ConnectionState,
  PlatformAuthStatusSnapshot,
  PlatformId,
} from '../core/types';
import { maskToken, sanitizeMessage } from '../core/syncEngine';
import { PLATFORM_PROFILES, type AuthScheme } from '../core/urlBuilder';
import { type ServerAuthConfig, resolveServerOnlyAuthFromEnv } from '../core/diagnosticProbe';
import {
  type EncryptedEnvelope,
  decryptSecretObject,
  encryptSecretObject,
  getEncryptionVaultStatus,
} from './cryptoVault';
import { createSupabaseServiceClient, createSupabaseUserClient } from './supabase';

export interface RuntimePlatformCredentials {
  authScheme: AuthScheme;
  token?: string;
  cookie?: string;
  customHeaderName?: string;
  updatedAt: string;
}

interface StoredVaultEntry {
  envelope: EncryptedEnvelope;
  authScheme: AuthScheme;
  customHeaderName?: string;
  tokenMask: string;
  hasToken: boolean;
  hasCookie: boolean;
  updatedAt: string;
}

export interface PlatformAuthTelemetry {
  lastAuthStatus: ConnectionState;
  lastHttpStatus: number | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  tokenExpiredAlert: boolean;
}

interface GlobalAuthStore {
  // Keyed by `${scopeId}::${service}` — stores ONLY encrypted envelopes, never plaintext!
  vaultEntries: Map<string, StoredVaultEntry>;
  telemetry: Map<string, PlatformAuthTelemetry>;
}

const globalForAuth = globalThis as unknown as {
  __maqamRgAuthStoreV2?: GlobalAuthStore;
};

function getAuthStore(): GlobalAuthStore {
  if (!globalForAuth.__maqamRgAuthStoreV2) {
    globalForAuth.__maqamRgAuthStoreV2 = {
      vaultEntries: new Map(),
      telemetry: new Map(),
    };
  }
  return globalForAuth.__maqamRgAuthStoreV2;
}

function storeKey(scopeId: string, service: PlatformId): string {
  return `${scopeId || '__global__'}::${service}`;
}

export interface TokenFormatCheck {
  valid: boolean;
  warning: string | null;
}

/**
 * Validates raw token hygiene without leaking the token value.
 * Catches the most common causes of `HTTP 401 Token is malformed`.
 */
export function validateTokenFormat(
  token: string | undefined,
  scheme: AuthScheme
): TokenFormatCheck {
  if (!token) {
    return { valid: true, warning: null };
  }

  if (/[\r\n]/.test(token)) {
    return {
      valid: false,
      warning: 'التوكن يحتوي على سطر جديد (newline) غير صالح — سيسبب HTTP 401 Token is malformed.',
    };
  }

  if (
    (token.startsWith('"') && token.endsWith('"')) ||
    (token.startsWith("'") && token.endsWith("'"))
  ) {
    return {
      valid: false,
      warning:
        'التوكن محاط بعلامات اقتباس ("...") — أزل علامات الاقتباس لتفادي HTTP 401 Token is malformed.',
    };
  }

  if ((scheme === 'bearer' || scheme === 'oauth') && /^bearer\s+/i.test(token)) {
    return {
      valid: false,
      warning:
        'التوكن يبدأ بكلمة "Bearer " بينما آلية المصادقة مضبوطة بالفعل على Bearer — هذا التكرار يسبب HTTP 401 Token is malformed. أدخل قيمة التوكن فقط بدون كلمة Bearer.',
    };
  }

  if (scheme === 'basic' && /^basic\s+/i.test(token)) {
    return {
      valid: false,
      warning: 'القيمة تبدأ بكلمة "Basic " المكررة — أدخل username:password أو القيمة المشفرة فقط.',
    };
  }

  if (scheme === 'token' && /^token\s+/i.test(token)) {
    return {
      valid: false,
      warning:
        'التوكن يبدأ بكلمة "Token " بينما آلية المصادقة مضبوطة على Token — أزل البادئة المكررة.',
    };
  }

  if (scheme !== 'raw-authorization' && scheme !== 'basic' && /\s/.test(token)) {
    return {
      valid: false,
      warning: 'التوكن يحتوي على مسافات داخلية غير صالحة — تحقق من نسخه كاملاً بدون مسافات.',
    };
  }

  if (token.startsWith('eyJ')) {
    const segments = token.split('.');
    if (segments.length !== 3 || segments.some((s) => s.length === 0)) {
      return {
        valid: false,
        warning:
          'صيغة JWT غير مكتملة (يجب أن تتكون من 3 مقاطع مفصولة بنقطتين) — سيسبب ذلك HTTP 401 Token is malformed.',
      };
    }
  }

  return { valid: true, warning: null };
}

const ALLOWED_SCHEMES: ReadonlySet<string> = new Set([
  'unverified',
  'none',
  'bearer',
  'basic',
  'token',
  'x-api-key',
  'raw-authorization',
  'cookie',
  'oauth',
  'custom',
]);

export function sanitizeAuthScheme(raw: string | undefined | null): AuthScheme {
  const clean = String(raw || '').trim().toLowerCase();
  if (ALLOWED_SCHEMES.has(clean)) {
    return clean as AuthScheme;
  }
  return 'unverified';
}

function decryptVaultEntry(entry: StoredVaultEntry | undefined): RuntimePlatformCredentials | null {
  if (!entry) return null;
  try {
    return decryptSecretObject<RuntimePlatformCredentials>(entry.envelope);
  } catch {
    return null;
  }
}

/**
 * Hydrates encrypted credentials from Supabase (if configured) into the encrypted server vault cache.
 * Never exposes plaintext outside the server process.
 */
export async function hydrateEncryptedCredentialsFromSupabase(
  userId: string,
  accessToken?: string | null
): Promise<void> {
  const client = accessToken ? createSupabaseUserClient(accessToken) : createSupabaseServiceClient();
  if (!client || !userId || userId === '__global__') return;

  try {
    const { data, error } = await client
      .from('platform_credentials_encrypted')
      .select('platform, auth_scheme, custom_header_name, token_mask, has_token, has_cookie, encrypted_payload, iv, auth_tag, key_version, updated_at')
      .eq('user_id', userId);
    if (error || !data) return;

    const store = getAuthStore();
    for (const row of data) {
      const service = row.platform as PlatformId;
      if (service !== 'maqam' && service !== 'rentalgate') continue;
      store.vaultEntries.set(storeKey(userId, service), {
        envelope: {
          ciphertext: row.encrypted_payload,
          iv: row.iv,
          authTag: row.auth_tag,
          algorithm: 'aes-256-gcm',
          keyVersion: row.key_version ?? 1,
          encryptedAt: row.updated_at,
        },
        authScheme: sanitizeAuthScheme(row.auth_scheme),
        customHeaderName: row.custom_header_name || undefined,
        tokenMask: row.token_mask || 'غير مُدخل',
        hasToken: Boolean(row.has_token),
        hasCookie: Boolean(row.has_cookie),
        updatedAt: row.updated_at,
      });
    }
  } catch {
    // Graceful fallback if table has not been migrated yet
  }
}

/**
 * Updates encrypted server-only credentials for a specific workspace & platform.
 * Encrypts with AES-256-GCM before storing in memory AND optionally persists ciphertext to Supabase.
 */
export function setRuntimePlatformCredentials(
  scopeId: string,
  service: PlatformId,
  input: {
    authScheme: string;
    token?: string | null;
    cookie?: string | null;
    customHeaderName?: string | null;
    clearSecrets?: boolean;
  }
): PlatformAuthStatusSnapshot {
  const store = getAuthStore();
  const key = storeKey(scopeId, service);

  if (input.clearSecrets) {
    store.vaultEntries.delete(key);
    store.telemetry.delete(key);
    return getPlatformAuthStatus(scopeId, service);
  }

  const prev = decryptVaultEntry(store.vaultEntries.get(key));
  const scheme = sanitizeAuthScheme(input.authScheme);

  const nextToken =
    input.token !== undefined && input.token !== null && input.token.trim().length > 0
      ? input.token.trim()
      : input.token === ''
        ? undefined
        : prev?.token;

  const nextCookie =
    input.cookie !== undefined && input.cookie !== null && input.cookie.trim().length > 0
      ? input.cookie.trim()
      : input.cookie === ''
        ? undefined
        : prev?.cookie;

  const customHeaderName =
    input.customHeaderName !== undefined && input.customHeaderName !== null
      ? input.customHeaderName.trim() || undefined
      : prev?.customHeaderName;

  if (customHeaderName && !/^[A-Za-z0-9-]+$/.test(customHeaderName)) {
    throw new Error(
      'اسم الترويسة المخصصة غير صالح. استخدم حروفاً إنجليزية وأرقاماً وشرطة (-) فقط.'
    );
  }

  const updatedAt = new Date().toISOString();
  const creds: RuntimePlatformCredentials = {
    authScheme: scheme,
    token: nextToken,
    cookie: nextCookie,
    customHeaderName,
    updatedAt,
  };

  const envelope = encryptSecretObject(creds);
  store.vaultEntries.set(key, {
    envelope,
    authScheme: scheme,
    customHeaderName,
    tokenMask: nextToken ? maskToken(nextToken) : 'غير مُدخل على الخادم',
    hasToken: Boolean(nextToken),
    hasCookie: Boolean(nextCookie),
    updatedAt,
  });

  if (input.token && input.token.trim().length > 0) {
    const prevTel = store.telemetry.get(key);
    if (prevTel) {
      store.telemetry.set(key, {
        ...prevTel,
        tokenExpiredAlert: false,
        lastError: null,
      });
    }
  }

  return getPlatformAuthStatus(scopeId, service);
}

/**
 * Persists the already-encrypted AES-256-GCM envelope to Supabase `platform_credentials_encrypted`
 * (or deletes it on clearSecrets). NEVER sends raw tokens to Supabase.
 */
export async function persistEncryptedCredentialsToSupabase(
  userId: string,
  accessToken: string | null,
  service: PlatformId,
  clearSecrets = false
): Promise<{ persistedToSupabase: boolean }> {
  const client = accessToken ? createSupabaseUserClient(accessToken) : createSupabaseServiceClient();
  if (!client || !userId || userId === '__global__') {
    return { persistedToSupabase: false };
  }

  try {
    if (clearSecrets) {
      await client
        .from('platform_credentials_encrypted')
        .delete()
        .eq('user_id', userId)
        .eq('platform', service);
      return { persistedToSupabase: true };
    }

    const entry = getAuthStore().vaultEntries.get(storeKey(userId, service));
    if (!entry) return { persistedToSupabase: false };

    const { error } = await client.from('platform_credentials_encrypted').upsert(
      {
        user_id: userId,
        platform: service,
        auth_scheme: entry.authScheme,
        custom_header_name: entry.customHeaderName ?? null,
        token_mask: entry.tokenMask,
        has_token: entry.hasToken,
        has_cookie: entry.hasCookie,
        encrypted_payload: entry.envelope.ciphertext,
        iv: entry.envelope.iv,
        auth_tag: entry.envelope.authTag,
        key_version: entry.envelope.keyVersion,
        updated_at: entry.updatedAt,
      },
      { onConflict: 'user_id,platform' }
    );
    return { persistedToSupabase: !error };
  } catch {
    return { persistedToSupabase: false };
  }
}

/**
 * Resolves effective server-only credentials for outgoing API requests.
 * Priority: Encrypted Vault override > Process Environment Variables.
 * INTERNAL SERVER USE ONLY — never serialize this return value in HTTP responses!
 */
export function resolveEffectivePlatformAuth(
  scopeId: string,
  service: PlatformId
): { auth: ServerAuthConfig; source: 'env' | 'encrypted_vault' | 'none' } {
  const store = getAuthStore();
  const entry = store.vaultEntries.get(storeKey(scopeId, service));
  const decrypted = decryptVaultEntry(entry);

  if (decrypted && (decrypted.token || decrypted.cookie || decrypted.authScheme !== 'none')) {
    return {
      auth: {
        scheme: decrypted.authScheme,
        token: decrypted.token,
        cookie: decrypted.cookie,
        customHeaderName: decrypted.customHeaderName,
      },
      source: 'encrypted_vault',
    };
  }

  const fromEnv = resolveServerOnlyAuthFromEnv(service);
  if (fromEnv.token || fromEnv.cookie) {
    return { auth: fromEnv, source: 'env' };
  }

  return { auth: { scheme: 'none' }, source: 'none' };
}

/**
 * Records non-sensitive authentication outcome after a live probe or pull.
 */
export function recordPlatformAuthOutcome(
  scopeId: string,
  service: PlatformId,
  outcome: {
    ok: boolean;
    httpStatus: number | null;
    errorCategory?: string;
    errorMessage?: string | null;
  }
): void {
  const store = getAuthStore();
  const key = storeKey(scopeId, service);
  const effective = resolveEffectivePlatformAuth(scopeId, service);
  const secrets = [effective.auth.token, effective.auth.cookie].filter(Boolean) as string[];
  const safeError = outcome.errorMessage ? sanitizeMessage(outcome.errorMessage, secrets) : null;

  const isAuthFailure =
    !outcome.ok &&
    (outcome.errorCategory === 'auth_error' ||
      outcome.httpStatus === 401 ||
      outcome.httpStatus === 403);

  const lastAuthStatus: ConnectionState = outcome.ok
    ? 'connected'
    : isAuthFailure
      ? 'expired'
      : effective.source === 'none'
        ? 'unconfigured'
        : 'error';

  store.telemetry.set(key, {
    lastAuthStatus,
    lastHttpStatus: outcome.httpStatus,
    lastCheckedAt: new Date().toISOString(),
    lastError: safeError,
    tokenExpiredAlert: isAuthFailure,
  });
}

/**
 * Returns a strictly redacted, frontend-safe authentication status snapshot for a single platform.
 * ZERO raw tokens or cookies ever leave this function.
 */
export function getPlatformAuthStatus(
  scopeId: string,
  service: PlatformId,
  baseUrlOverride?: string
): PlatformAuthStatusSnapshot {
  const profile = PLATFORM_PROFILES[service];
  const { auth, source } = resolveEffectivePlatformAuth(scopeId, service);
  const tel = getAuthStore().telemetry.get(storeKey(scopeId, service));
  const formatCheck = validateTokenFormat(auth.token, auth.scheme);
  const vaultMeta = getEncryptionVaultStatus();

  const configured = Boolean(auth.token || auth.cookie);
  const mappedScheme: CoreAuthScheme =
    auth.scheme === 'bearer' ||
    auth.scheme === 'basic' ||
    auth.scheme === 'token' ||
    auth.scheme === 'x-api-key' ||
    auth.scheme === 'custom' ||
    auth.scheme === 'cookie' ||
    auth.scheme === 'oauth' ||
    auth.scheme === 'raw-authorization'
      ? auth.scheme
      : 'unverified';

  return {
    service,
    label: profile.labelAr,
    baseUrl: baseUrlOverride || profile.defaultBaseUrl,
    configured,
    credentialSource: source,
    encryptedAtRest: source === 'encrypted_vault',
    encryptionAlgorithm: source === 'encrypted_vault' ? vaultMeta.algorithm : 'none',
    authScheme: mappedScheme,
    customHeaderName: auth.customHeaderName || null,
    tokenHintMasked: auth.token ? maskToken(auth.token) : 'غير مُدخل على الخادم',
    hasSessionCookie: Boolean(auth.cookie),
    tokenFormatValid: formatCheck.valid,
    formatWarning: formatCheck.warning,
    tokenExpiredAlert: Boolean(tel?.tokenExpiredAlert),
    lastAuthStatus: tel?.lastAuthStatus ?? 'unconfigured',
    lastHttpStatus: tel?.lastHttpStatus ?? null,
    lastCheckedAt: tel?.lastCheckedAt ?? null,
    lastError: tel?.lastError ?? null,
  };
}

export function getAllPlatformAuthStatuses(
  scopeId: string,
  baseUrls?: { maqam?: string; rentalgate?: string }
): Record<PlatformId, PlatformAuthStatusSnapshot> {
  return {
    maqam: getPlatformAuthStatus(scopeId, 'maqam', baseUrls?.maqam),
    rentalgate: getPlatformAuthStatus(scopeId, 'rentalgate', baseUrls?.rentalgate),
  };
}

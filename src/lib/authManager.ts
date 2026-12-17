/**
 * Phase 6: Independent Server-Only Authentication Manager for Al Maqam & Rental Gate.
 *
 * Security Guarantees:
 * - Completely independent credentials & auth schemes per platform (maqam vs rentalgate).
 * - Secrets are read from process.env OR secure runtime server memory (globalThis) ONLY.
 * - Raw tokens & session cookies are NEVER returned to the frontend, NEVER written to disk,
 *   and NEVER included in logs.
 * - Never assumes Bearer unless explicitly configured via *_AUTH_SCHEME or admin selection.
 * - Validates token format before sending (catches duplicate "Bearer " prefix, stray quotes,
 *   newlines, and malformed JWT structure that cause HTTP 401 Token is malformed).
 * - Never fabricates non-existent token-refresh endpoints.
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

export interface RuntimePlatformCredentials {
  authScheme: AuthScheme;
  token?: string;
  cookie?: string;
  customHeaderName?: string;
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
  // Keyed by `${scopeId}::${service}` where scopeId is userId or '__global__'
  credentials: Map<string, RuntimePlatformCredentials>;
  telemetry: Map<string, PlatformAuthTelemetry>;
}

const globalForAuth = globalThis as unknown as {
  __maqamRgAuthStore?: GlobalAuthStore;
};

function getAuthStore(): GlobalAuthStore {
  if (!globalForAuth.__maqamRgAuthStore) {
    globalForAuth.__maqamRgAuthStore = {
      credentials: new Map(),
      telemetry: new Map(),
    };
  }
  return globalForAuth.__maqamRgAuthStore;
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

  if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
    return {
      valid: false,
      warning: 'التوكن محاط بعلامات اقتباس ("...") — أزل علامات الاقتباس لتفادي HTTP 401 Token is malformed.',
    };
  }

  if (scheme === 'bearer' && /^bearer\s+/i.test(token)) {
    return {
      valid: false,
      warning:
        'التوكن يبدأ بكلمة "Bearer " بينما آلية المصادقة مضبوطة بالفعل على Bearer — هذا التكرار يسبب HTTP 401 Token is malformed. أدخل قيمة التوكن فقط بدون كلمة Bearer.',
    };
  }

  if (scheme === 'token' && /^token\s+/i.test(token)) {
    return {
      valid: false,
      warning:
        'التوكن يبدأ بكلمة "Token " بينما آلية المصادقة مضبوطة على Token — أزل البادئة المكررة.',
    };
  }

  if (scheme !== 'raw-authorization' && /\s/.test(token)) {
    return {
      valid: false,
      warning: 'التوكن يحتوي على مسافات داخلية غير صالحة — تحقق من نسخه كاملاً بدون مسافات.',
    };
  }

  // If it looks like a JWT (starts with eyJ), verify it has exactly 3 dot-separated Base64URL segments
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
  'token',
  'x-api-key',
  'raw-authorization',
  'cookie',
  'custom',
]);

export function sanitizeAuthScheme(raw: string | undefined | null): AuthScheme {
  const clean = String(raw || '').trim().toLowerCase();
  if (ALLOWED_SCHEMES.has(clean)) {
    return clean as AuthScheme;
  }
  return 'unverified';
}

/**
 * Updates runtime server-only credentials in memory for a specific workspace & platform.
 * NEVER persists secrets to plaintext files and NEVER returns the raw secrets.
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
    store.credentials.delete(key);
    store.telemetry.delete(key);
    return getPlatformAuthStatus(scopeId, service);
  }

  const prev = store.credentials.get(key);
  const scheme = sanitizeAuthScheme(input.authScheme);

  // Preserve existing runtime token/cookie if the user only changed the authScheme without re-typing secret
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

  // Validate custom header name strictly against HTTP header token syntax
  if (customHeaderName && !/^[A-Za-z0-9-]+$/.test(customHeaderName)) {
    throw new Error('اسم الترويسة المخصصة غير صالح. استخدم حروفاً إنجليزية وأرقاماً وشرطة (-) فقط.');
  }

  store.credentials.set(key, {
    authScheme: scheme,
    token: nextToken,
    cookie: nextCookie,
    customHeaderName,
    updatedAt: new Date().toISOString(),
  });

  // Reset expired alert when new credentials are supplied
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
 * Resolves effective server-only credentials for outgoing API requests.
 * Priority: Workspace Runtime Memory override > Process Environment Variables.
 * INTERNAL SERVER USE ONLY — never serialize this return value in HTTP responses!
 */
export function resolveEffectivePlatformAuth(
  scopeId: string,
  service: PlatformId
): { auth: ServerAuthConfig; source: 'env' | 'runtime_memory' | 'none' } {
  const store = getAuthStore();
  const runtime = store.credentials.get(storeKey(scopeId, service));
  if (runtime && (runtime.token || runtime.cookie || runtime.authScheme !== 'none')) {
    return {
      auth: {
        scheme: runtime.authScheme,
        token: runtime.token,
        cookie: runtime.cookie,
        customHeaderName: runtime.customHeaderName,
      },
      source: 'runtime_memory',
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

  const configured = Boolean(auth.token || auth.cookie);
  const mappedScheme: CoreAuthScheme =
    auth.scheme === 'bearer' ||
    auth.scheme === 'token' ||
    auth.scheme === 'x-api-key' ||
    auth.scheme === 'custom' ||
    auth.scheme === 'cookie'
      ? auth.scheme
      : 'unverified';

  return {
    service,
    label: profile.labelAr,
    baseUrl: baseUrlOverride || profile.defaultBaseUrl,
    configured,
    credentialSource: source,
    authScheme: mappedScheme,
    customHeaderName: auth.customHeaderName || null,
    tokenHintMasked: auth.token ? maskToken(auth.token) : 'غير مُدخل على الخادم',
    hasSessionCookie: Boolean(auth.cookie),
    tokenFormatValid: formatCheck.valid,
    formatWarning: formatCheck.warning,
    tokenExpiredAlert: Boolean(tel?.tokenExpiredAlert),
    lastAuthStatus: tel?.lastAuthStatus ?? (configured ? 'unconfigured' : 'unconfigured'),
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

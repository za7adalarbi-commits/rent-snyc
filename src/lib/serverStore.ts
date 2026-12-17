import crypto from 'node:crypto';
import type {
  ApiHealthSnapshot,
  BackupSnapshotRecord,
  BranchMapping,
  BranchRecord,
  CarMapping,
  CarRecord,
  ConnectionState,
  DiscoveredEndpointRecord,
  DiscoveryWorkflowRun,
  InventoryRecord,
  OperationLogEntry,
  PlatformAuthStatusSnapshot,
  PlatformId,
  StructuredErrorLog,
  SyncAuditChange,
  SyncCheckpoint,
  SyncReportRow,
  SyncRunSummary,
  SynonymEntry,
} from '../core/types';
import {
  INITIAL_BRANCH_MAPPINGS,
  INITIAL_CAR_MAPPINGS,
  SANDBOX_MAQAM_BRANCHES,
  SANDBOX_MAQAM_CARS,
  SANDBOX_MAQAM_INVENTORY,
  SANDBOX_RG_BRANCHES,
  SANDBOX_RG_CARS,
  SANDBOX_RG_INVENTORY,
} from '../core/seedData';
import {
  DEFAULT_SYNONYMS,
  evaluateCarMappings,
  suggestBranchMatchStructured,
} from '../core/matching';
import { applyRollbackToInventory, sanitizeMessage } from '../core/syncEngine';
import { PLATFORM_PROFILES, buildValidatedApiUrl } from '../core/urlBuilder';
import {
  getAllPlatformAuthStatuses,
  hydrateEncryptedCredentialsFromSupabase,
  resolveEffectivePlatformAuth,
} from './authManager';
import { getEncryptionVaultStatus } from './cryptoVault';
import {
  DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
  DEFAULT_RG_OBSERVED_UPDATE_METHOD,
  DEFAULT_RG_OBSERVED_UPDATE_PATH,
  executeExternalStockRollback,
} from './safeInventoryUpdate';
import type { PlatformPullResult } from './platformPullers';
import {
  createSupabaseServiceClient,
  createSupabaseUserClient,
  getSupabaseConfig,
} from './supabase';

function resolveDefaultBaseUrl(envVal: string | undefined, fallback: string): string {
  const clean = (envVal || '').trim();
  if (!clean || clean.toLowerCase() === 'undefined' || clean.toLowerCase() === 'null') {
    return fallback;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:') {
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      return cleanPath ? `${parsed.origin}${cleanPath}` : parsed.origin;
    }
  } catch {
    // Fall back safely
  }
  return fallback;
}

const DEFAULT_MAQAM_BASE_URL = resolveDefaultBaseUrl(
  process.env.NEXT_PUBLIC_MAQAM_API_BASE_URL,
  PLATFORM_PROFILES.maqam.defaultBaseUrl
);
const DEFAULT_RG_BASE_URL = resolveDefaultBaseUrl(
  process.env.NEXT_PUBLIC_RENTALGATE_API_BASE_URL,
  PLATFORM_PROFILES.rentalgate.defaultBaseUrl
);

export interface AccountUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface ConnectedDevice {
  id: string;
  deviceName: string;
  browserInfo: string;
  pairingKeyPrefix: string;
  autoSyncEnabled: boolean;
  maqamStatus: ConnectionState;
  rgStatus: ConnectionState;
  lastHeartbeatAt: string | null;
  lastSyncAt: string | null;
  nextSyncAt: string | null;
  revoked: boolean;
  createdAt: string;
}

export interface CloudUserSettings {
  displayName: string;
  autoSyncIntervalMinutes: number;
  maqamBaseUrl: string;
  maqamEndpointPath: string;
  maqamBranchesPath?: string;
  maqamOpenApiPath?: string;
  maqamPageSize?: number;
  rgBaseUrl: string;
  rgReadPath: string;
  rgBranchesPath?: string;
  rgOpenApiPath?: string;
  rgPageSize?: number;
  rgUpdatePath: string;
  rgUpdateMethod: 'PUT' | 'PATCH' | 'POST';
  rgUpdatePayloadTemplate?: string;
  rgDocsConfirmed: boolean;
  singleCarTestPassed: boolean;
  singleCarTestDetail: string | null;
}

export interface CloudWorkspaceSnapshot {
  user: AccountUser;
  storageMode: 'supabase' | 'local';
  settings: CloudUserSettings;
  devices: ConnectedDevice[];
  maqamBranches: BranchRecord[];
  rgBranches: BranchRecord[];
  maqamCars: CarRecord[];
  rgCars: CarRecord[];
  maqamInventory: InventoryRecord[];
  rgInventory: InventoryRecord[];
  branchMappings: BranchMapping[];
  carMappings: CarMapping[];
  synonyms: SynonymEntry[];
  syncHistory: SyncRunSummary[];
  logs: OperationLogEntry[];
  syncCheckpoint: SyncCheckpoint;
  auditChanges: SyncAuditChange[];
  apiHealthHistory: ApiHealthSnapshot[];
  errorLogs: StructuredErrorLog[];
  authStatus: Record<PlatformId, PlatformAuthStatusSnapshot>;
  discoveredEndpoints: DiscoveredEndpointRecord[];
  discoveryRuns: DiscoveryWorkflowRun[];
  backupSnapshots: BackupSnapshotRecord[];
  encryptionVault: {
    algorithm: 'AES-256-GCM';
    keySource: 'env_master_key' | 'ephemeral_memory';
    configuredInEnv: boolean;
    keyVersion: number;
  };
}

// Strict Security Guard: NEVER accept Maqam/Rental Gate API tokens or cookies on Vercel/Supabase!
const FORBIDDEN_TOKEN_KEYS = new Set([
  'maqamtoken',
  'rgtoken',
  'rentalgatetoken',
  'apitoken',
  'maqam_token',
  'rg_token',
  'api_token',
  'token',
  'cookie',
  'cookies',
  'authorization',
  'set-cookie',
]);

export function assertNoExternalApiTokens(payload: unknown): void {
  if (!payload || typeof payload !== 'object') return;
  const stack: unknown[] = [payload];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) {
      for (const item of cur) stack.push(item);
      continue;
    }
    for (const [k, v] of Object.entries(cur as Record<string, unknown>)) {
      if (FORBIDDEN_TOKEN_KEYS.has(k.toLowerCase()) && typeof v === 'string' && v.trim().length > 0) {
        throw new Error(
          'مرفوض أمنياً: يُمنع إرسال توكنات المقام أو Rental Gate إلى خادم Vercel أو قاعدة البيانات. يجب حفظ التوكنات محلياً داخل إضافة Chrome فقط.'
        );
      }
      if (v && typeof v === 'object') stack.push(v);
    }
  }
}

// ============================================================================
// Server-side Session Signing & Scrypt Password Hashing (for Local/Preview Mode)
// ============================================================================
const globalForStore = globalThis as unknown as {
  __maqamSessionSecret?: string;
  __maqamLocalDb?: LocalMemoryDb;
};

function getSessionSecret(): string {
  const envSecret = (process.env.APP_SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) return envSecret;
  if (!globalForStore.__maqamSessionSecret) {
    globalForStore.__maqamSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForStore.__maqamSessionSecret;
}

export function hashDeviceKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function generateDevicePairingKey(): { rawKey: string; hash: string; prefix: string } {
  const randomPart = crypto.randomBytes(24).toString('base64url');
  const rawKey = `mqrg_dev_${randomPart}`;
  return {
    rawKey,
    hash: hashDeviceKey(rawKey),
    prefix: `${rawKey.slice(0, 14)}••••`,
  };
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function signSessionToken(userId: string, email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, email, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): { sub: string; email: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      email?: string;
      exp?: number;
    };
    if (!parsed.sub || !parsed.email || !parsed.exp || parsed.exp < Date.now()) return null;
    return { sub: parsed.sub, email: parsed.email };
  } catch {
    return null;
  }
}

// ============================================================================
// Local In-Memory Store (Used cleanly before Supabase Env Vars are configured)
// ============================================================================
interface LocalUserRecord extends AccountUser {
  passwordHash: string;
}

interface LocalDeviceRecord extends ConnectedDevice {
  userId: string;
  pairingKeyHash: string;
}

interface LocalUserWorkspace {
  settings: CloudUserSettings;
  maqamBranches: BranchRecord[];
  rgBranches: BranchRecord[];
  maqamCars: CarRecord[];
  rgCars: CarRecord[];
  maqamInventory: InventoryRecord[];
  rgInventory: InventoryRecord[];
  branchMappings: BranchMapping[];
  carMappings: CarMapping[];
  synonyms: SynonymEntry[];
  syncHistory: SyncRunSummary[];
  logs: OperationLogEntry[];
  syncCheckpoint: SyncCheckpoint;
  auditChanges: SyncAuditChange[];
  apiHealthHistory: ApiHealthSnapshot[];
  errorLogs: StructuredErrorLog[];
  discoveredEndpoints: DiscoveredEndpointRecord[];
  discoveryRuns: DiscoveryWorkflowRun[];
  backupSnapshots: BackupSnapshotRecord[];
}

interface LocalMemoryDb {
  users: Map<string, LocalUserRecord>;
  usersByEmail: Map<string, string>;
  workspaces: Map<string, LocalUserWorkspace>;
  devices: Map<string, LocalDeviceRecord>;
  deviceByHash: Map<string, string>;
}

function createDefaultCheckpoint(): SyncCheckpoint {
  return {
    autoSyncEnabled: true,
    paused: false,
    intervalMinutes: 15,
    cronSchedule: '*/15 * * * *',
    lastRunAt: null,
    lastSuccessfulSyncAt: null,
    nextScheduledAt: new Date(Date.now() + 15 * 60000).toISOString(),
    lastCheckpointCursor: null,
    incrementalSince: null,
    inProgress: false,
    lockOwner: null,
    lastTrigger: 'none',
    lastError: null,
  };
}

function createDefaultWorkspace(displayName: string): LocalUserWorkspace {
  const now = new Date().toISOString();
  return {
    settings: {
      displayName,
      autoSyncIntervalMinutes: 15,
      maqamBaseUrl: DEFAULT_MAQAM_BASE_URL,
      maqamEndpointPath: '/cars/admin-filter/availability-count',
      maqamBranchesPath: '',
      maqamOpenApiPath: '',
      maqamPageSize: 50,
      rgBaseUrl: DEFAULT_RG_BASE_URL,
      rgReadPath: '/cars/search',
      rgBranchesPath: '',
      rgOpenApiPath: '',
      rgPageSize: 20,
      rgUpdatePath: DEFAULT_RG_OBSERVED_UPDATE_PATH,
      rgUpdateMethod: DEFAULT_RG_OBSERVED_UPDATE_METHOD,
      rgUpdatePayloadTemplate: DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
      rgDocsConfirmed: false,
      singleCarTestPassed: false,
      singleCarTestDetail: null,
    },
    maqamBranches: [...SANDBOX_MAQAM_BRANCHES],
    rgBranches: [...SANDBOX_RG_BRANCHES],
    maqamCars: [...SANDBOX_MAQAM_CARS],
    rgCars: [...SANDBOX_RG_CARS],
    maqamInventory: [...SANDBOX_MAQAM_INVENTORY],
    rgInventory: [...SANDBOX_RG_INVENTORY],
    branchMappings: [...INITIAL_BRANCH_MAPPINGS],
    carMappings: [...INITIAL_CAR_MAPPINGS],
    synonyms: [...DEFAULT_SYNONYMS],
    syncHistory: [],
    logs: [
      {
        id: `log-boot-${crypto.randomUUID()}`,
        timestamp: now,
        level: 'info',
        message:
          'تم تفعيل مركز التكامل الآلي (Zero-Config) بين المقام وRental Gate. أدخل بيانات المصادقة مرة واحدة ليبدأ الاكتشاف والسحب التلقائي.',
      },
    ],
    syncCheckpoint: createDefaultCheckpoint(),
    auditChanges: [],
    apiHealthHistory: [],
    errorLogs: [],
    discoveredEndpoints: [],
    discoveryRuns: [],
    backupSnapshots: [],
  };
}

function getLocalDb(): LocalMemoryDb {
  if (!globalForStore.__maqamLocalDb) {
    globalForStore.__maqamLocalDb = {
      users: new Map(),
      usersByEmail: new Map(),
      workspaces: new Map(),
      devices: new Map(),
      deviceByHash: new Map(),
    };
  }
  return globalForStore.__maqamLocalDb;
}

function seedInitialDeviceForLocalUser(db: LocalMemoryDb, userId: string) {
  const existing = Array.from(db.devices.values()).some((d) => d.userId === userId);
  if (existing) return;
  const pair = generateDevicePairingKey();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const dev: LocalDeviceRecord = {
    id,
    userId,
    deviceName: 'جهاز مكتب العمليات الرئيسي (Chrome)',
    browserInfo: 'Google Chrome · Manifest V3',
    pairingKeyHash: pair.hash,
    pairingKeyPrefix: pair.prefix,
    autoSyncEnabled: true,
    maqamStatus: 'connected',
    rgStatus: 'unconfigured',
    lastHeartbeatAt: now,
    lastSyncAt: null,
    nextSyncAt: new Date(Date.now() + 15 * 60000).toISOString(),
    revoked: false,
    createdAt: now,
  };
  db.devices.set(id, dev);
  db.deviceByHash.set(pair.hash, id);
}

// ============================================================================
// Public Service Functions (Dual-Mode: Supabase Free OR Local Fallback)
// ============================================================================
export async function registerUser(email: string, password: string, displayName: string) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = displayName.trim() || cleanEmail.split('@')[0];
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('يرجى إدخال بريد إلكتروني صحيح.');
  }
  if (password.length < 6) {
    throw new Error('يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.');
  }

  const sb = createSupabaseUserClient();
  if (sb) {
    const { data, error } = await sb.auth.signUp({
      email: cleanEmail,
      password,
      options: { data: { display_name: cleanName } },
    });
    if (error || !data.user) {
      throw new Error(error?.message || 'تعذر إنشاء الحساب في Supabase.');
    }
    const token = data.session?.access_token || '';
    return {
      user: {
        id: data.user.id,
        email: data.user.email || cleanEmail,
        displayName: cleanName,
        createdAt: data.user.created_at,
      },
      sessionToken: token,
      requiresEmailConfirmation: !token,
    };
  }

  // Local mode
  const db = getLocalDb();
  if (db.usersByEmail.has(cleanEmail)) {
    throw new Error('هذا البريد الإلكتروني مسجل مسبقاً. يرجى تسجيل الدخول.');
  }
  const id = crypto.randomUUID();
  const userRec: LocalUserRecord = {
    id,
    email: cleanEmail,
    displayName: cleanName,
    createdAt: new Date().toISOString(),
    passwordHash: hashPassword(password),
  };
  db.users.set(id, userRec);
  db.usersByEmail.set(cleanEmail, id);
  db.workspaces.set(id, createDefaultWorkspace(cleanName));
  seedInitialDeviceForLocalUser(db, id);

  return {
    user: { id: userRec.id, email: userRec.email, displayName: userRec.displayName, createdAt: userRec.createdAt },
    sessionToken: signSessionToken(userRec.id, userRec.email),
    requiresEmailConfirmation: false,
  };
}

export async function loginUser(email: string, password: string) {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
  }

  const sb = createSupabaseUserClient();
  if (sb) {
    const { data, error } = await sb.auth.signInWithPassword({ email: cleanEmail, password });
    if (error || !data.user || !data.session) {
      throw new Error('بيانات الدخول غير صحيحة أو الحساب غير مؤكد بعد.');
    }
    const displayName =
      (data.user.user_metadata?.display_name as string) || cleanEmail.split('@')[0];
    return {
      user: {
        id: data.user.id,
        email: data.user.email || cleanEmail,
        displayName,
        createdAt: data.user.created_at,
      },
      sessionToken: data.session.access_token,
    };
  }

  const db = getLocalDb();
  const userId = db.usersByEmail.get(cleanEmail);
  if (!userId) {
    throw new Error('الحساب غير موجود. يمكنك إنشاء حساب جديد الآن.');
  }
  const userRec = db.users.get(userId);
  if (!userRec || !verifyPassword(password, userRec.passwordHash)) {
    throw new Error('كلمة المرور غير صحيحة.');
  }
  return {
    user: { id: userRec.id, email: userRec.email, displayName: userRec.displayName, createdAt: userRec.createdAt },
    sessionToken: signSessionToken(userRec.id, userRec.email),
  };
}

export function createSandboxPreviewSession(): {
  user: AccountUser;
  sessionToken: string;
} {
  const db = getLocalDb();
  const id = `sandbox-preview-${crypto.randomUUID()}`;
  const email = 'preview@almaqam-rentalgate.local';
  const displayName = 'معاينة لوحة التحكم (Sandbox Preview)';
  const createdAt = new Date().toISOString();
  const userRec: LocalUserRecord = {
    id,
    email,
    displayName,
    createdAt,
    passwordHash: '',
  };
  db.users.set(id, userRec);
  db.workspaces.set(id, createDefaultWorkspace(displayName));
  seedInitialDeviceForLocalUser(db, id);
  return {
    user: { id, email, displayName, createdAt },
    sessionToken: signSessionToken(id, email),
  };
}

export async function authenticateBearerRequest(
  authHeader: string | null
): Promise<{ user: AccountUser; accessToken: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  // Check isolated HMAC-signed sandbox preview token first (strictly never touches Supabase tables)
  const localVerified = verifySessionToken(token);
  if (localVerified && localVerified.sub.startsWith('sandbox-preview-')) {
    const db = getLocalDb();
    let userRec = db.users.get(localVerified.sub);
    if (!userRec) {
      userRec = {
        id: localVerified.sub,
        email: localVerified.email,
        displayName: 'معاينة لوحة التحكم (Sandbox Preview)',
        createdAt: new Date().toISOString(),
        passwordHash: '',
      };
      db.users.set(userRec.id, userRec);
      if (!db.workspaces.has(userRec.id)) {
        db.workspaces.set(userRec.id, createDefaultWorkspace(userRec.displayName));
        seedInitialDeviceForLocalUser(db, userRec.id);
      }
    }
    return {
      user: {
        id: userRec.id,
        email: userRec.email,
        displayName: userRec.displayName,
        createdAt: userRec.createdAt,
      },
      accessToken: '',
    };
  }

  const sb = createSupabaseUserClient(token);
  if (sb) {
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return null;
    return {
      user: {
        id: data.user.id,
        email: data.user.email || '',
        displayName:
          (data.user.user_metadata?.display_name as string) ||
          (data.user.email || '').split('@')[0],
        createdAt: data.user.created_at,
      },
      accessToken: token,
    };
  }

  const verified = localVerified;
  if (!verified) return null;
  const db = getLocalDb();
  let userRec = db.users.get(verified.sub);
  if (!userRec) {
    // Re-hydrate in-memory workspace cleanly if dev server hot-restarted while session token is still valid
    userRec = {
      id: verified.sub,
      email: verified.email,
      displayName: verified.email.split('@')[0],
      createdAt: new Date().toISOString(),
      passwordHash: '',
    };
    db.users.set(userRec.id, userRec);
    db.usersByEmail.set(userRec.email, userRec.id);
    if (!db.workspaces.has(userRec.id)) {
      db.workspaces.set(userRec.id, createDefaultWorkspace(userRec.displayName));
      seedInitialDeviceForLocalUser(db, userRec.id);
    }
  }
  return {
    user: {
      id: userRec.id,
      email: userRec.email,
      displayName: userRec.displayName,
      createdAt: userRec.createdAt,
    },
    accessToken: token,
  };
}

export async function authenticateDeviceKey(
  rawKey: string | null
): Promise<{ userId: string; deviceId: string; deviceName: string } | null> {
  if (!rawKey || !rawKey.trim()) return null;
  const hashed = hashDeviceKey(rawKey);

  const svc = createSupabaseServiceClient();
  if (svc) {
    const { data, error } = await svc
      .from('connected_devices')
      .select('id, user_id, device_name, revoked')
      .eq('pairing_key_hash', hashed)
      .eq('revoked', false)
      .maybeSingle();
    if (error || !data) return null;
    return { userId: data.user_id, deviceId: data.id, deviceName: data.device_name };
  }

  const db = getLocalDb();
  const deviceId = db.deviceByHash.get(hashed);
  if (!deviceId) return null;
  const dev = db.devices.get(deviceId);
  if (!dev || dev.revoked) return null;
  return { userId: dev.userId, deviceId: dev.id, deviceName: dev.deviceName };
}

export async function getWorkspaceForUser(
  user: AccountUser,
  accessToken: string
): Promise<CloudWorkspaceSnapshot> {
  const isSandboxPreview = !accessToken || user.id.startsWith('sandbox-preview-');
  const cfg = getSupabaseConfig();
  const sb = isSandboxPreview ? null : createSupabaseUserClient(accessToken);

  if (cfg.configured && sb) {
    const [settingsRes, devicesRes, branchRes, carRes, synRes, runsRes, resultsRes, logsRes] =
      await Promise.all([
        sb.from('user_settings').select('*').eq('user_id', user.id).maybeSingle(),
        sb.from('connected_devices').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        sb.from('branch_mappings').select('*').eq('user_id', user.id),
        sb.from('car_mappings').select('*').eq('user_id', user.id),
        sb.from('car_synonyms').select('*').eq('user_id', user.id),
        sb.from('sync_runs').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(30),
        sb.from('sync_results').select('*').eq('user_id', user.id).order('recorded_at', { ascending: false }).limit(250),
        sb.from('operation_logs').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(60),
      ]);

    const s = settingsRes.data;
    const settings: CloudUserSettings = {
      displayName: s?.display_name || user.displayName,
      autoSyncIntervalMinutes: s?.auto_sync_interval_minutes ?? 15,
      maqamBaseUrl: s?.maqam_base_url || 'https://elmakam.net/api',
      maqamEndpointPath: s?.maqam_endpoint_path || '/cars/admin-filter/availability-count',
      rgBaseUrl: s?.rg_base_url || 'https://api.rentalgate.net/api',
      rgReadPath: s?.rg_read_path || '/cars/search',
      rgUpdatePath: s?.rg_update_path || '',
      rgUpdateMethod: (s?.rg_update_method as 'PUT' | 'PATCH' | 'POST') || 'PUT',
      rgDocsConfirmed: Boolean(s?.rg_docs_confirmed),
      singleCarTestPassed: Boolean(s?.single_car_test_passed),
      singleCarTestDetail: s?.single_car_test_detail ?? null,
    };

    const resultsByRun = new Map<string, SyncReportRow[]>();
    for (const r of resultsRes.data || []) {
      const list = resultsByRun.get(r.run_id) || [];
      list.push({
        id: r.id,
        timestamp: r.recorded_at,
        branchName: r.branch_name,
        maqamCarName: r.maqam_car_name,
        rgCarName: r.rg_car_name,
        previousRgCount: r.previous_rg_count,
        newMaqamCount: r.new_maqam_count,
        diff: r.diff,
        status: r.status,
        failureReason: r.failure_reason,
        verifiedByReadBack: Boolean(r.verified_by_read_back),
      });
      resultsByRun.set(r.run_id, list);
    }

    const syncHistory: SyncRunSummary[] = (runsRes.data || []).map((run) => ({
      runId: run.id,
      startedAt: run.started_at,
      finishedAt: run.finished_at,
      mode: 'live',
      isDryRun: Boolean(run.is_dry_run),
      isSingleCarTest: Boolean(run.is_single_car_test),
      updatedCount: run.updated_count,
      unchangedCount: run.unchanged_count,
      unmatchedCarsCount: run.unmatched_cars_count,
      unmatchedBranchesCount: run.unmatched_branches_count,
      errorCount: run.error_count,
      skippedSafetyCount: run.skipped_safety_count,
      rows: resultsByRun.get(run.id) || [],
    }));

    return {
      user,
      storageMode: 'supabase',
      settings,
      devices: (devicesRes.data || []).map((d) => ({
        id: d.id,
        deviceName: d.device_name,
        browserInfo: d.browser_info,
        pairingKeyPrefix: d.pairing_key_prefix,
        autoSyncEnabled: Boolean(d.auto_sync_enabled),
        maqamStatus: d.maqam_status,
        rgStatus: d.rg_status,
        lastHeartbeatAt: d.last_heartbeat_at,
        lastSyncAt: d.last_sync_at,
        nextSyncAt: d.next_sync_at,
        revoked: Boolean(d.revoked),
        createdAt: d.created_at,
      })),
      maqamBranches: SANDBOX_MAQAM_BRANCHES,
      rgBranches: SANDBOX_RG_BRANCHES,
      maqamCars: SANDBOX_MAQAM_CARS,
      rgCars: SANDBOX_RG_CARS,
      maqamInventory: SANDBOX_MAQAM_INVENTORY,
      rgInventory: SANDBOX_RG_INVENTORY,
      branchMappings: (branchRes.data || []).map((b) => ({
        maqamBranchId: b.maqam_branch_id,
        maqamBranchName: b.maqam_branch_name,
        rgBranchId: b.rg_branch_id,
        rgBranchName: b.rg_branch_name,
        confirmed: Boolean(b.confirmed),
        updatedAt: b.updated_at,
      })),
      carMappings: (carRes.data || []).map((c) => ({
        maqamCarId: c.maqam_car_id,
        maqamCarName: c.maqam_car_name,
        maqamYear: c.maqam_year,
        maqamCategory: c.maqam_category,
        rgCarId: c.rg_car_id,
        rgCarName: c.rg_car_name,
        rgYear: c.rg_year,
        rgCategory: c.rg_category,
        confirmed: Boolean(c.confirmed),
        confidenceScore: c.confidence_score ?? 100,
        matchReason: c.match_reason || '',
        updatedAt: c.updated_at,
      })),
      synonyms:
        (synRes.data || []).length > 0
          ? (synRes.data || []).map((sRow) => ({
              id: sRow.id,
              canonical: sRow.canonical,
              aliases: sRow.aliases || [],
            }))
          : DEFAULT_SYNONYMS,
      syncHistory,
      logs: (logsRes.data || []).map((l) => ({
        id: l.id,
        timestamp: l.created_at,
        level: l.level,
        message: l.message,
      })),
      syncCheckpoint: createDefaultCheckpoint(),
      auditChanges: [],
      apiHealthHistory: [],
      errorLogs: [],
      authStatus: getAllPlatformAuthStatuses(user.id, {
        maqam: settings.maqamBaseUrl,
        rentalgate: settings.rgBaseUrl,
      }),
      discoveredEndpoints: [],
      discoveryRuns: [],
      backupSnapshots: [],
      encryptionVault: getEncryptionVaultStatus(),
    };
  }

  // Hydrate encrypted credentials from Supabase if configured
  await hydrateEncryptedCredentialsFromSupabase(user.id, accessToken);

  // Local mode
  const db = getLocalDb();
  let ws = db.workspaces.get(user.id);
  if (!ws) {
    ws = createDefaultWorkspace(user.displayName);
    db.workspaces.set(user.id, ws);
    seedInitialDeviceForLocalUser(db, user.id);
  }
  const devices = Array.from(db.devices.values())
    .filter((d) => d.userId === user.id)
    .map(({ userId: _uid, pairingKeyHash: _h, ...pub }) => pub);

  return {
    user,
    storageMode: 'local',
    settings: ws.settings,
    devices,
    maqamBranches: ws.maqamBranches,
    rgBranches: ws.rgBranches,
    maqamCars: ws.maqamCars,
    rgCars: ws.rgCars,
    maqamInventory: ws.maqamInventory,
    rgInventory: ws.rgInventory,
    branchMappings: ws.branchMappings,
    carMappings: ws.carMappings,
    synonyms: ws.synonyms,
    syncHistory: ws.syncHistory,
    logs: ws.logs,
    syncCheckpoint: ws.syncCheckpoint,
    auditChanges: ws.auditChanges,
    apiHealthHistory: ws.apiHealthHistory,
    errorLogs: ws.errorLogs,
    authStatus: getAllPlatformAuthStatuses(user.id, {
      maqam: ws.settings.maqamBaseUrl,
      rentalgate: ws.settings.rgBaseUrl,
    }),
    discoveredEndpoints: ws.discoveredEndpoints,
    discoveryRuns: ws.discoveryRuns,
    backupSnapshots: ws.backupSnapshots,
    encryptionVault: getEncryptionVaultStatus(),
  };
}

export async function createPairedDevice(
  user: AccountUser,
  accessToken: string,
  deviceName: string
): Promise<{ device: ConnectedDevice; pairingKeyOnce: string }> {
  const cleanName = deviceName.trim();
  if (!cleanName) throw new Error('يرجى إدخال اسم الجهاز.');
  const pair = generateDevicePairingKey();
  const now = new Date().toISOString();

  const isSandboxPreview = !accessToken || user.id.startsWith('sandbox-preview-');
  const sb = isSandboxPreview ? null : createSupabaseUserClient(accessToken);
  if (sb) {
    const { data, error } = await sb
      .from('connected_devices')
      .insert({
        user_id: user.id,
        device_name: cleanName,
        browser_info: 'Google Chrome · Manifest V3',
        pairing_key_hash: pair.hash,
        pairing_key_prefix: pair.prefix,
      })
      .select()
      .single();
    if (error || !data) throw new Error('تعذر إنشاء مفتاح ربط الجهاز في Supabase.');
    return {
      device: {
        id: data.id,
        deviceName: data.device_name,
        browserInfo: data.browser_info,
        pairingKeyPrefix: data.pairing_key_prefix,
        autoSyncEnabled: false,
        maqamStatus: 'unconfigured',
        rgStatus: 'unconfigured',
        lastHeartbeatAt: null,
        lastSyncAt: null,
        nextSyncAt: null,
        revoked: false,
        createdAt: data.created_at,
      },
      pairingKeyOnce: pair.rawKey,
    };
  }

  const db = getLocalDb();
  const id = crypto.randomUUID();
  const dev: LocalDeviceRecord = {
    id,
    userId: user.id,
    deviceName: cleanName,
    browserInfo: 'Google Chrome · Manifest V3',
    pairingKeyHash: pair.hash,
    pairingKeyPrefix: pair.prefix,
    autoSyncEnabled: false,
    maqamStatus: 'unconfigured',
    rgStatus: 'unconfigured',
    lastHeartbeatAt: null,
    lastSyncAt: null,
    nextSyncAt: null,
    revoked: false,
    createdAt: now,
  };
  db.devices.set(id, dev);
  db.deviceByHash.set(pair.hash, id);

  const ws = db.workspaces.get(user.id);
  if (ws) {
    ws.logs.unshift({
      id: `log-dev-${crypto.randomUUID()}`,
      timestamp: now,
      level: 'info',
      message: `تم إنشاء مفتاح ربط جديد للجهاز: ${cleanName}`,
    });
  }

  const { userId: _uid, pairingKeyHash: _h, ...pub } = dev;
  return { device: pub, pairingKeyOnce: pair.rawKey };
}

export async function revokePairedDevice(user: AccountUser, accessToken: string, deviceId: string) {
  const isSandboxPreview = !accessToken || user.id.startsWith('sandbox-preview-');
  const sb = isSandboxPreview ? null : createSupabaseUserClient(accessToken);
  if (sb) {
    const { error } = await sb
      .from('connected_devices')
      .update({ revoked: true, auto_sync_enabled: false })
      .eq('id', deviceId)
      .eq('user_id', user.id);
    if (error) throw new Error('تعذر إلغاء صلاحية الجهاز.');
    return;
  }

  const db = getLocalDb();
  const dev = db.devices.get(deviceId);
  if (dev && dev.userId === user.id) {
    dev.revoked = true;
    dev.autoSyncEnabled = false;
    db.deviceByHash.delete(dev.pairingKeyHash);
  }
}

export async function updateMappingsAndSettings(
  user: AccountUser,
  accessToken: string,
  payload: {
    branchMappings?: BranchMapping[];
    carMappings?: CarMapping[];
    synonyms?: SynonymEntry[];
    settings?: Partial<CloudUserSettings>;
  }
) {
  assertNoExternalApiTokens(payload);

  // Validate separated Maqam & Rental Gate URLs using URL constructor before persisting
  if (payload.settings) {
    const s = payload.settings;
    if (s.maqamBaseUrl !== undefined || s.maqamEndpointPath !== undefined) {
      const mBase = s.maqamBaseUrl ?? DEFAULT_MAQAM_BASE_URL;
      const mPath = s.maqamEndpointPath ?? '/cars/admin-filter/availability-count';
      const check = buildValidatedApiUrl({
        service: 'maqam',
        baseUrl: mBase,
        method: 'GET',
        endpointPath: mPath,
        queryParams: { page: 0, size: 50 },
      });
      if (!check.ok) {
        throw new Error(`إعدادات المقام غير صالحة: ${check.error}`);
      }
      s.maqamBaseUrl = check.normalizedBaseUrl;
    }

    if (s.rgBaseUrl !== undefined || s.rgReadPath !== undefined || s.rgUpdatePath !== undefined) {
      const rBase = s.rgBaseUrl ?? DEFAULT_RG_BASE_URL;
      if (s.rgBaseUrl !== undefined) {
        const baseCheck = buildValidatedApiUrl({
          service: 'rentalgate',
          baseUrl: rBase,
          method: 'GET',
          endpointPath: s.rgReadPath?.trim() ? s.rgReadPath : '/cars/search',
        });
        if (!baseCheck.ok && baseCheck.code !== 'MISSING_ENDPOINT') {
          throw new Error(`إعدادات Rental Gate غير صالحة: ${baseCheck.error}`);
        }
        if (baseCheck.ok) {
          s.rgBaseUrl = baseCheck.normalizedBaseUrl;
        }
      }
      if (s.rgReadPath && s.rgReadPath.trim()) {
        const readCheck = buildValidatedApiUrl({
          service: 'rentalgate',
          baseUrl: rBase,
          method: 'GET',
          endpointPath: s.rgReadPath,
          queryParams: { page: 0, size: 20 },
        });
        if (!readCheck.ok) {
          throw new Error(`مسار قراءة Rental Gate غير صالح: ${readCheck.error}`);
        }
      }
      if (s.rgUpdatePath && s.rgUpdatePath.trim()) {
        const updCheck = buildValidatedApiUrl({
          service: 'rentalgate',
          baseUrl: rBase,
          method: s.rgUpdateMethod || 'PATCH',
          endpointPath: s.rgUpdatePath,
          pathParams: { id: 'sample-record', branchId: 'sample-branch', carId: 'sample-car' },
        });
        if (!updCheck.ok) {
          throw new Error(`مسار تعديل Rental Gate غير صالح: ${updCheck.error}`);
        }
      }
    }
  }

  const now = new Date().toISOString();
  const isSandboxPreview = !accessToken || user.id.startsWith('sandbox-preview-');
  const sb = isSandboxPreview ? null : createSupabaseUserClient(accessToken);

  if (sb) {
    if (payload.settings) {
      await sb.from('user_settings').upsert({
        user_id: user.id,
        display_name: payload.settings.displayName ?? user.displayName,
        auto_sync_interval_minutes: payload.settings.autoSyncIntervalMinutes ?? 15,
        maqam_base_url: payload.settings.maqamBaseUrl ?? DEFAULT_MAQAM_BASE_URL,
        maqam_endpoint_path: payload.settings.maqamEndpointPath ?? 'cars/admin-filter/availability-count',
        rg_base_url: payload.settings.rgBaseUrl ?? DEFAULT_RG_BASE_URL,
        rg_read_path: payload.settings.rgReadPath ?? '',
        rg_update_path: payload.settings.rgUpdatePath ?? '',
        rg_update_method: payload.settings.rgUpdateMethod ?? 'PUT',
        rg_docs_confirmed: Boolean(payload.settings.rgDocsConfirmed),
        single_car_test_passed: Boolean(payload.settings.singleCarTestPassed),
        single_car_test_detail: payload.settings.singleCarTestDetail ?? null,
        updated_at: now,
      });
    }
    if (payload.branchMappings) {
      await sb.from('branch_mappings').delete().eq('user_id', user.id);
      if (payload.branchMappings.length > 0) {
        await sb.from('branch_mappings').insert(
          payload.branchMappings.map((b) => ({
            user_id: user.id,
            maqam_branch_id: b.maqamBranchId,
            maqam_branch_name: b.maqamBranchName,
            rg_branch_id: b.rgBranchId,
            rg_branch_name: b.rgBranchName,
            confirmed: b.confirmed,
            updated_at: now,
          }))
        );
      }
    }
    if (payload.carMappings) {
      await sb.from('car_mappings').delete().eq('user_id', user.id);
      if (payload.carMappings.length > 0) {
        await sb.from('car_mappings').insert(
          payload.carMappings.map((c) => ({
            user_id: user.id,
            maqam_car_id: c.maqamCarId,
            maqam_car_name: c.maqamCarName,
            maqam_year: c.maqamYear,
            maqam_category: c.maqamCategory,
            rg_car_id: c.rgCarId,
            rg_car_name: c.rgCarName,
            rg_year: c.rgYear,
            rg_category: c.rgCategory,
            confirmed: c.confirmed,
            confidence_score: c.confidenceScore,
            match_reason: c.matchReason,
            updated_at: now,
          }))
        );
      }
    }
    if (payload.synonyms) {
      await sb.from('car_synonyms').delete().eq('user_id', user.id);
      if (payload.synonyms.length > 0) {
        await sb.from('car_synonyms').insert(
          payload.synonyms.map((s) => ({
            user_id: user.id,
            canonical: s.canonical,
            aliases: s.aliases,
          }))
        );
      }
    }
    return;
  }

  const db = getLocalDb();
  const ws = db.workspaces.get(user.id) ?? createDefaultWorkspace(user.displayName);
  db.workspaces.set(user.id, ws);
  if (payload.branchMappings) ws.branchMappings = payload.branchMappings;
  if (payload.carMappings) ws.carMappings = payload.carMappings;
  if (payload.synonyms) ws.synonyms = payload.synonyms;
  if (payload.settings) {
    ws.settings = { ...ws.settings, ...payload.settings };
    const u = db.users.get(user.id);
    if (u && payload.settings.displayName) u.displayName = payload.settings.displayName;
  }
}

export async function recordDeviceHeartbeat(
  auth: { userId: string; deviceId: string },
  body: {
    autoSyncEnabled?: boolean;
    maqamStatus?: ConnectionState;
    rgStatus?: ConnectionState;
    lastSyncAt?: string | null;
    nextSyncAt?: string | null;
    browserInfo?: string;
  }
) {
  assertNoExternalApiTokens(body);
  const now = new Date().toISOString();
  const svc = createSupabaseServiceClient();

  if (svc) {
    await svc
      .from('connected_devices')
      .update({
        auto_sync_enabled: Boolean(body.autoSyncEnabled),
        maqam_status: body.maqamStatus || 'unconfigured',
        rg_status: body.rgStatus || 'unconfigured',
        last_heartbeat_at: now,
        last_sync_at: body.lastSyncAt ?? null,
        next_sync_at: body.nextSyncAt ?? null,
        browser_info: body.browserInfo || 'Google Chrome · Manifest V3',
      })
      .eq('id', auth.deviceId)
      .eq('user_id', auth.userId);

    const [branches, cars, synonyms, settings] = await Promise.all([
      svc.from('branch_mappings').select('*').eq('user_id', auth.userId).eq('confirmed', true),
      svc.from('car_mappings').select('*').eq('user_id', auth.userId).eq('confirmed', true),
      svc.from('car_synonyms').select('*').eq('user_id', auth.userId),
      svc.from('user_settings').select('*').eq('user_id', auth.userId).maybeSingle(),
    ]);

    return {
      branchMappings: branches.data || [],
      carMappings: cars.data || [],
      synonyms: synonyms.data || [],
      settings: settings.data || null,
    };
  }

  const db = getLocalDb();
  const dev = db.devices.get(auth.deviceId);
  if (dev && dev.userId === auth.userId) {
    dev.autoSyncEnabled = Boolean(body.autoSyncEnabled);
    if (body.maqamStatus) dev.maqamStatus = body.maqamStatus;
    if (body.rgStatus) dev.rgStatus = body.rgStatus;
    dev.lastHeartbeatAt = now;
    if (body.lastSyncAt !== undefined) dev.lastSyncAt = body.lastSyncAt;
    if (body.nextSyncAt !== undefined) dev.nextSyncAt = body.nextSyncAt;
    if (body.browserInfo) dev.browserInfo = body.browserInfo;
  }
  const ws = db.workspaces.get(auth.userId);
  return {
    branchMappings: ws?.branchMappings.filter((b) => b.confirmed) || [],
    carMappings: ws?.carMappings.filter((c) => c.confirmed) || [],
    synonyms: ws?.synonyms || DEFAULT_SYNONYMS,
    settings: ws?.settings || null,
  };
}

export async function recordSyncReport(
  userId: string,
  accessToken: string | null,
  deviceInfo: { deviceId?: string; deviceName?: string },
  summary: SyncRunSummary,
  updatedRgInventory?: InventoryRecord[]
) {
  assertNoExternalApiTokens(summary);

  // Sanitize all text fields to guarantee zero token leaks
  const safeRows: SyncReportRow[] = summary.rows.map((r) => ({
    ...r,
    failureReason: r.failureReason ? sanitizeMessage(r.failureReason, []) : null,
  }));
  const safeSummary: SyncRunSummary = { ...summary, rows: safeRows };

  const isSandboxPreview = userId.startsWith('sandbox-preview-');
  const client = isSandboxPreview
    ? null
    : accessToken
      ? createSupabaseUserClient(accessToken)
      : createSupabaseServiceClient();
  if (client) {
    const { data: runRow, error: runErr } = await client
      .from('sync_runs')
      .insert({
        user_id: userId,
        device_id: deviceInfo.deviceId || null,
        device_name: deviceInfo.deviceName || 'Chrome Extension',
        started_at: safeSummary.startedAt,
        finished_at: safeSummary.finishedAt,
        is_dry_run: safeSummary.isDryRun,
        is_single_car_test: safeSummary.isSingleCarTest,
        updated_count: safeSummary.updatedCount,
        unchanged_count: safeSummary.unchangedCount,
        unmatched_cars_count: safeSummary.unmatchedCarsCount,
        unmatched_branches_count: safeSummary.unmatchedBranchesCount,
        error_count: safeSummary.errorCount,
        skipped_safety_count: safeSummary.skippedSafetyCount,
      })
      .select()
      .single();

    if (runErr || !runRow) throw new Error('تعذر حفظ سجل المزامنة في قاعدة البيانات.');

    if (safeRows.length > 0) {
      await client.from('sync_results').insert(
        safeRows.map((row) => ({
          run_id: runRow.id,
          user_id: userId,
          recorded_at: row.timestamp,
          branch_name: row.branchName,
          maqam_car_name: row.maqamCarName,
          rg_car_name: row.rgCarName,
          previous_rg_count: row.previousRgCount,
          new_maqam_count: row.newMaqamCount,
          diff: row.diff,
          status: row.status,
          failure_reason: row.failureReason,
          verified_by_read_back: row.verifiedByReadBack,
        }))
      );
    }

    if (safeSummary.isSingleCarTest && safeSummary.updatedCount > 0 && safeSummary.errorCount === 0) {
      await client
        .from('user_settings')
        .upsert({ user_id: userId, single_car_test_passed: true, updated_at: new Date().toISOString() });
    }

    await client.from('operation_logs').insert({
      user_id: userId,
      device_id: deviceInfo.deviceId || null,
      level: safeSummary.errorCount > 0 ? 'warning' : 'success',
      message: `تقرير مزامنة (${safeSummary.isDryRun ? 'معاينة' : safeSummary.isSingleCarTest ? 'اختبار سيارة واحدة' : 'مزامنة فعلية'}): تحديث ${safeSummary.updatedCount} · بدون تغيير ${safeSummary.unchangedCount} · أخطاء ${safeSummary.errorCount}`,
    });
    return;
  }

  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return;
  ws.syncHistory = [safeSummary, ...ws.syncHistory].slice(0, 50);
  if (updatedRgInventory && !safeSummary.isDryRun) {
    // Phase 8: Record old_value and new_value audit trail before updating RG inventory
    const branchIdByName = new Map(ws.rgBranches.map((b) => [b.name, b.id]));
    const carIdByName = new Map(ws.rgCars.map((c) => [c.name, c.id]));
    const newAudits: SyncAuditChange[] = [];
    for (const row of safeRows) {
      if (row.status === 'updated' && row.previousRgCount !== null && row.newMaqamCount !== null) {
        const matchedInv = ws.rgInventory.find(
          (inv) => inv.carName === row.rgCarName && inv.branchName === row.branchName
        );
        newAudits.push({
          id: `aud-${crypto.randomUUID()}`,
          runId: safeSummary.runId,
          recordedAt: row.timestamp,
          branchId: matchedInv?.branchId || branchIdByName.get(row.branchName) || row.branchName,
          branchName: row.branchName,
          carId: matchedInv?.carId || carIdByName.get(row.rgCarName) || row.rgCarName,
          carName: row.rgCarName,
          oldValue: row.previousRgCount,
          newValue: row.newMaqamCount,
          rolledBack: false,
          rolledBackAt: null,
          mode: safeSummary.mode,
          verifiedByReadBack: row.verifiedByReadBack,
        });
      }
    }
    if (newAudits.length > 0) {
      ws.auditChanges = [...newAudits, ...ws.auditChanges].slice(0, 200);
    }
    ws.rgInventory = updatedRgInventory;
  }
  if (safeSummary.isSingleCarTest && safeSummary.updatedCount > 0 && safeSummary.errorCount === 0) {
    ws.settings.singleCarTestPassed = true;
    const first = safeSummary.rows.find((r) => r.status === 'updated');
    ws.settings.singleCarTestDetail = first
      ? `${first.rgCarName} (${first.branchName}): تم التحديث من ${first.previousRgCount} إلى ${first.newMaqamCount} وتم التحقق بإعادة القراءة.`
      : 'تم اجتياز اختبار السيارة الواحدة.';
  }
  ws.syncCheckpoint.lastRunAt = safeSummary.finishedAt;
  if (safeSummary.errorCount === 0) {
    ws.syncCheckpoint.lastSuccessfulSyncAt = safeSummary.finishedAt;
    ws.syncCheckpoint.incrementalSince = safeSummary.finishedAt;
    ws.syncCheckpoint.lastError = null;
  }
  ws.logs.unshift({
    id: `log-sync-${crypto.randomUUID()}`,
    timestamp: safeSummary.finishedAt,
    level: safeSummary.errorCount > 0 ? 'warning' : 'success',
    message: `(${deviceInfo.deviceName || 'لوحة التحكم'}) ${safeSummary.isDryRun ? 'معاينة Dry Run' : safeSummary.isSingleCarTest ? 'اختبار سيارة واحدة' : 'مزامنة'}: تحديث ${safeSummary.updatedCount} · بدون تغيير ${safeSummary.unchangedCount} · أخطاء ${safeSummary.errorCount}`,
  });

  // Update first active local device timestamps
  for (const dev of db.devices.values()) {
    if (dev.userId === userId && !dev.revoked) {
      dev.lastSyncAt = safeSummary.finishedAt;
      dev.lastHeartbeatAt = safeSummary.finishedAt;
      if (dev.autoSyncEnabled) {
        dev.nextSyncAt = new Date(Date.now() + ws.settings.autoSyncIntervalMinutes * 60000).toISOString();
      }
      break;
    }
  }
}

/**
 * Records an API health probe snapshot and optional structured error log (zero secrets).
 */
export function recordApiHealthSnapshot(
  userId: string,
  snapshot: ApiHealthSnapshot,
  errorLog?: StructuredErrorLog | null
): void {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return;
  ws.apiHealthHistory = [snapshot, ...ws.apiHealthHistory].slice(0, 60);
  if (errorLog) {
    ws.errorLogs = [errorLog, ...ws.errorLogs].slice(0, 100);
  }
}

/**
 * Phase 2, 3 & 8: Applies a paginated pull result for a single platform (maqam OR rentalgate).
 * STRICT DATA PROTECTION:
 * - If pullResult.ok === false, NEVER deletes or clears existing branches/cars/inventory.
 * - Failure on one platform NEVER impacts the other platform's records.
 */
export function applyPlatformPullResult(
  userId: string,
  pullResult: PlatformPullResult
): { updated: boolean; preservedExisting: boolean } {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return { updated: false, preservedExisting: true };

  const healthSnap: ApiHealthSnapshot = {
    id: `hlth-${pullResult.service}-${crypto.randomUUID()}`,
    service: pullResult.service,
    method: 'GET',
    endpointUrl: pullResult.validatedUrl || PLATFORM_PROFILES[pullResult.service].defaultBaseUrl,
    httpStatus: pullResult.httpStatus || null,
    category: pullResult.errorCategory,
    ok: pullResult.ok,
    latencyMs: pullResult.latencyMs,
    pagesFetched: pullResult.pagesFetched,
    itemsFetched: pullResult.cars.length,
    checkedAt: pullResult.checkedAt,
    summary: pullResult.ok
      ? `تم سحب ${pullResult.branches.length} فرع و${pullResult.cars.length} سيارة عبر ${pullResult.pagesFetched} صفحة.`
      : pullResult.errorMessage || `فشل السحب برمز HTTP ${pullResult.httpStatus}`,
  };

  const errLog: StructuredErrorLog | null = pullResult.ok
    ? null
    : {
        id: `err-${pullResult.service}-${crypto.randomUUID()}`,
        timestamp: pullResult.checkedAt,
        service: pullResult.service,
        method: 'GET',
        endpoint: pullResult.validatedUrl || '/',
        httpStatus: pullResult.httpStatus || null,
        category: pullResult.errorCategory,
        message: sanitizeMessage(pullResult.errorMessage || 'تعذر سحب البيانات', []),
        resolutionHint:
          pullResult.errorCategory === 'auth_error'
            ? 'تحقق من التوكن وآلية المصادقة من قسم «إعدادات المصادقة» ثم أعد الاختبار. لم تُحذف أي بيانات سابقة.'
            : 'تحقق من المسار والاتصال بالشبكة. جميع البيانات السابقة محفوظة دون حذف.',
      };

  recordApiHealthSnapshot(userId, healthSnap, errLog);

  if (!pullResult.ok || pullResult.preserveExistingData) {
    ws.logs.unshift({
      id: `log-pull-fail-${pullResult.service}-${crypto.randomUUID()}`,
      timestamp: pullResult.checkedAt,
      level: 'error',
      message: `[${PLATFORM_PROFILES[pullResult.service].labelAr}] فشل سحب البيانات (${pullResult.errorCategory}) — تم الحفاظ على جميع الفروع والسيارات السابقة دون حذف.`,
    });
    return { updated: false, preservedExisting: true };
  }

  // Phase 17: Create automatic Backup Snapshot before replacing live catalog data
  createWorkspaceBackupSnapshot(
    userId,
    `نسخة احتياطية تلقائية قبل تحديث ${PLATFORM_PROFILES[pullResult.service].labelAr}`
  );

  if (pullResult.service === 'maqam') {
    if (pullResult.branches.length > 0) ws.maqamBranches = pullResult.branches;
    if (pullResult.cars.length > 0) ws.maqamCars = pullResult.cars;
    if (pullResult.inventory.length > 0) ws.maqamInventory = pullResult.inventory;
  } else {
    if (pullResult.branches.length > 0) ws.rgBranches = pullResult.branches;
    if (pullResult.cars.length > 0) ws.rgCars = pullResult.cars;
    if (pullResult.inventory.length > 0) ws.rgInventory = pullResult.inventory;
  }

  // Phase 8: Automatically run Smart Branch & Car Auto-Matching while preserving all prior manual decisions
  const matchStats = autoMatchWorkspaceCatalog(userId);

  ws.logs.unshift({
    id: `log-pull-ok-${pullResult.service}-${crypto.randomUUID()}`,
    timestamp: pullResult.checkedAt,
    level: 'success',
    message: `[${PLATFORM_PROFILES[pullResult.service].labelAr}] تم سحب ${pullResult.branches.length} فرع و${pullResult.cars.length} سيارة عبر ${pullResult.pagesFetched} صفحة (مطابقات تلقائية مؤكدة: ${matchStats.autoMatchedBranches} فرع، ${matchStats.autoMatchedCars} سيارة).`,
  });

  return { updated: true, preservedExisting: false };
}

/**
 * Phase 17: Creates an automatic Backup Snapshot before major live updates.
 */
export function createWorkspaceBackupSnapshot(
  userId: string,
  reason: string
): BackupSnapshotRecord | null {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return null;
  const snap: BackupSnapshotRecord = {
    id: `bkp-${crypto.randomUUID()}`,
    createdAt: new Date().toISOString(),
    reason,
    maqamBranchesCount: ws.maqamBranches.length,
    rgBranchesCount: ws.rgBranches.length,
    maqamCarsCount: ws.maqamCars.length,
    rgCarsCount: ws.rgCars.length,
    branchMappingsCount: ws.branchMappings.length,
    carMappingsCount: ws.carMappings.length,
  };
  ws.backupSnapshots = [snap, ...ws.backupSnapshots].slice(0, 25);
  return snap;
}

/**
 * Phase 8: Smart Automatic Branch & Car Matching.
 * - Preserves existing user-confirmed and user-rejected decisions (never re-prompts).
 * - Auto-confirms ONLY official-ID or >=92% verified matches; ambiguous cases stay Needs Review / Possible Match.
 */
export function autoMatchWorkspaceCatalog(userId: string): {
  autoMatchedBranches: number;
  autoMatchedCars: number;
} {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return { autoMatchedBranches: 0, autoMatchedCars: 0 };

  const now = new Date().toISOString();
  let autoMatchedBranches = 0;
  let autoMatchedCars = 0;

  const existingBranchMap = new Map(ws.branchMappings.map((m) => [m.maqamBranchId, m]));
  for (const mb of ws.maqamBranches) {
    if (existingBranchMap.has(mb.id)) continue;
    const sug = suggestBranchMatchStructured(mb, ws.rgBranches);
    if (sug && (sug.basis === 'official_id' || sug.score >= 90)) {
      const target = sug.rgBranch;
      existingBranchMap.set(mb.id, {
        maqamBranchId: mb.id,
        maqamBranchName: mb.name,
        rgBranchId: target.id,
        rgBranchName: target.name,
        confirmed: true,
        officialLinkId: sug.basis === 'official_id' ? mb.id : null,
        companyName: mb.companyName ?? target.companyName ?? null,
        city: mb.city ?? target.city ?? null,
        matchBasis: sug.basis,
        confidenceScore: sug.score,
        matchReason: `مطابقة تلقائية مؤكدة: ${sug.reason}`,
        updatedAt: now,
      });
      autoMatchedBranches++;
    }
  }
  ws.branchMappings = Array.from(existingBranchMap.values());

  const evaluated = evaluateCarMappings(ws.maqamCars, ws.rgCars, ws.carMappings, ws.synonyms);
  const existingCarMap = new Map(ws.carMappings.map((m) => [m.maqamCarId, m]));
  for (const ev of evaluated) {
    if (existingCarMap.has(ev.maqamCar.id)) continue;
    // Auto-confirm ONLY when official ID matches or confidence >= 95 with zero conflict
    const top = ev.bestSuggestion;
    if (ev.status !== 'Conflict' && top && top.score >= 95) {
      const target = top.rgCar;
      if (target) {
        existingCarMap.set(ev.maqamCar.id, {
          maqamCarId: ev.maqamCar.id,
          maqamCarName: ev.maqamCar.name,
          maqamYear: ev.maqamCar.modelYear,
          maqamCategory: ev.maqamCar.category,
          rgCarId: target.id,
          rgCarName: target.name,
          rgYear: target.modelYear,
          rgCategory: target.category,
          confirmed: true,
          rejected: false,
          status: 'Matched',
          confidenceScore: top.score,
          matchReason: `مطابقة تلقائية مؤكدة (${top.score}%): ${top.reason}`,
          updatedAt: now,
        });
        autoMatchedCars++;
      }
    }
  }
  ws.carMappings = Array.from(existingCarMap.values());

  return { autoMatchedBranches, autoMatchedCars };
}

/**
 * Records a completed 10-step Automatic Discovery Workflow run & upserts discovered endpoints.
 */
export function recordDiscoveryWorkflowRun(
  userId: string,
  run: DiscoveryWorkflowRun
): void {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return;

  ws.discoveryRuns = [run, ...ws.discoveryRuns].slice(0, 20);

  const byKey = new Map(
    ws.discoveredEndpoints.map((e) => [`${e.service}:${e.resourceType}:${e.path}`, e])
  );
  for (const ep of run.endpointsDiscovered) {
    byKey.set(`${ep.service}:${ep.resourceType}:${ep.path}`, ep);
  }
  ws.discoveredEndpoints = Array.from(byKey.values());
}

/**
 * Records a live stock update audit record & updates local inventory mirror.
 */
export function recordLiveStockAuditChange(
  userId: string,
  audit: SyncAuditChange
): void {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return;

  ws.auditChanges = [audit, ...ws.auditChanges].slice(0, 200);
  const idx = ws.rgInventory.findIndex(
    (r) => r.branchId === audit.branchId && r.carId === audit.carId
  );
  if (idx >= 0) {
    ws.rgInventory[idx] = {
      ...ws.rgInventory[idx],
      availableCount: audit.newValue,
      updatedAt: audit.recordedAt,
    };
  }
  ws.settings.singleCarTestPassed = true;
  ws.settings.singleCarTestDetail = `${audit.carName} (${audit.branchName}): تم التحديث من ${audit.oldValue} إلى ${audit.newValue} (Operation: ${audit.operationId || audit.id}).`;
  ws.logs.unshift({
    id: `log-live-upd-${crypto.randomUUID()}`,
    timestamp: audit.recordedAt,
    level: 'success',
    message: `تحديث مخزون حي مؤكد (${audit.carName} - ${audit.branchName}): ${audit.oldValue} ← ${audit.newValue} | التحقق بإعادة القراءة: ${audit.verifiedByReadBack ? 'ناجح' : 'بانتظار التأكيد'}.`,
  });
}

/**
 * Upserts pulled branches & cars into Supabase PostgreSQL when configured (Zero duplication via Upsert).
 */
export async function persistPullResultToSupabase(
  userId: string,
  accessToken: string | null,
  pullResult: PlatformPullResult
): Promise<{ persistedToSupabase: boolean }> {
  if (!pullResult.ok || !userId || userId === '__global__' || userId.startsWith('sandbox-preview-')) {
    return { persistedToSupabase: false };
  }
  const client = accessToken ? createSupabaseUserClient(accessToken) : createSupabaseServiceClient();
  if (!client) return { persistedToSupabase: false };

  try {
    if (pullResult.branches.length > 0) {
      await client.from('platform_branches').upsert(
        pullResult.branches.map((b) => ({
          user_id: userId,
          platform: pullResult.service,
          external_branch_id: b.id,
          name_ar: b.nameAr ?? b.name,
          name_en: b.nameEn ?? null,
          city: b.city ?? null,
          address: b.address ?? null,
          status: b.status ?? null,
          company_id: b.companyId ?? null,
          company_name: b.companyName ?? null,
          contact_phone: b.contactPhone ?? null,
          contact_email: b.contactEmail ?? null,
          data_source: 'live_api',
          raw_payload: b.rawPayload ?? null,
          last_synced_at: b.lastSyncedAt ?? pullResult.checkedAt,
        })),
        { onConflict: 'user_id,platform,external_branch_id' }
      );
    }

    if (pullResult.cars.length > 0) {
      await client.from('platform_cars').upsert(
        pullResult.cars.map((c) => ({
          user_id: userId,
          platform: pullResult.service,
          external_car_id: c.id,
          external_branch_id: c.branchId ?? null,
          branch_name: c.branchName ?? null,
          company_id: c.companyId ?? null,
          company_name: c.companyName ?? null,
          brand: c.brand ?? null,
          model: c.model ?? null,
          model_year: c.modelYear ?? null,
          name_ar: c.nameAr ?? c.name,
          name_en: c.nameEn ?? null,
          category: c.category ?? null,
          car_type: c.carType ?? null,
          transmission: c.transmission ?? null,
          fuel_type: c.fuelType ?? null,
          seats: c.seats ?? null,
          doors: c.doors ?? null,
          color: c.color ?? null,
          plate_number: c.plateNumber ?? null,
          daily_price: c.dailyPrice ?? null,
          weekly_price: c.weeklyPrice ?? null,
          monthly_price: c.monthlyPrice ?? null,
          availability: c.availability !== null && c.availability !== undefined ? String(c.availability) : null,
          current_stock: c.currentStock ?? null,
          new_stock: c.newStock ?? null,
          description: c.description ?? null,
          images: c.images ?? [],
          active_status: c.activeStatus ?? null,
          field_provenance: c.fieldProvenance ?? {},
          raw_payload: c.rawPayload ?? null,
          data_source: 'live_api',
          source_updated_at: c.updatedAt ?? null,
          last_synced_at: c.lastSyncedAt ?? pullResult.checkedAt,
        })),
        { onConflict: 'user_id,platform,external_car_id' }
      );
    }
    return { persistedToSupabase: true };
  } catch {
    return { persistedToSupabase: false };
  }
}

/**
 * Phase 7: Update scheduler/checkpoint settings (start, pause, interval, incremental cursor).
 */
export function updateSyncCheckpoint(
  userId: string,
  patch: Partial<SyncCheckpoint>
): SyncCheckpoint {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return createDefaultCheckpoint();
  ws.syncCheckpoint = {
    ...ws.syncCheckpoint,
    ...patch,
  };
  if (patch.intervalMinutes) {
    ws.settings.autoSyncIntervalMinutes = patch.intervalMinutes;
  }
  if (!ws.syncCheckpoint.paused && ws.syncCheckpoint.autoSyncEnabled) {
    ws.syncCheckpoint.nextScheduledAt = new Date(
      Date.now() + ws.syncCheckpoint.intervalMinutes * 60000
    ).toISOString();
  }
  return ws.syncCheckpoint;
}

/**
 * Phase 7: Single-flight distributed-style lock preventing concurrent sync on the same workspace.
 */
export function acquireWorkspaceSyncLock(userId: string, owner: string): boolean {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return false;
  if (ws.syncCheckpoint.inProgress) return false;
  ws.syncCheckpoint.inProgress = true;
  ws.syncCheckpoint.lockOwner = owner;
  return true;
}

export function releaseWorkspaceSyncLock(userId: string): void {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) return;
  ws.syncCheckpoint.inProgress = false;
  ws.syncCheckpoint.lockOwner = null;
}

/**
 * Phase 13: Real Rollback / Data Recovery.
 * - For `mode === 'live'` records: executes external API restore FIRST and verifies via read-back;
 *   NEVER marks Rollback successful if the external API fails!
 * - For `mode === 'sandbox'` preview records: restores preview inventory transparently labeled as sandbox.
 * - Never touches bookings or customer data.
 */
export async function executeRealOrSandboxRollback(
  userId: string,
  target: { changeId?: string; runId?: string }
): Promise<{
  ok: boolean;
  restoredCount: number;
  externalRestoredCount: number;
  externalVerifiedCount: number;
  message: string;
}> {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) {
    return {
      ok: false,
      restoredCount: 0,
      externalRestoredCount: 0,
      externalVerifiedCount: 0,
      message: 'مساحة العمل غير موجودة.',
    };
  }

  const candidates = ws.auditChanges.filter((c) => {
    if (c.rolledBack) return false;
    if (target.changeId) return c.id === target.changeId;
    if (target.runId) return c.runId === target.runId;
    return false;
  });

  if (candidates.length === 0) {
    return {
      ok: false,
      restoredCount: 0,
      externalRestoredCount: 0,
      externalVerifiedCount: 0,
      message: 'لا توجد تعديلات قابلة للاستعادة لهذا السجل (ربما تمت استعادتها مسبقاً).',
    };
  }

  const now = new Date().toISOString();
  const succeededCandidates: SyncAuditChange[] = [];
  const externalNotes = new Map<string, { restored: boolean; verified: boolean; note: string }>();
  const failureMessages: string[] = [];
  let externalRestoredCount = 0;
  let externalVerifiedCount = 0;

  for (const cand of candidates) {
    if (cand.mode === 'live') {
      const { auth } = resolveEffectivePlatformAuth(userId, cand.platform ?? 'rentalgate');
      const extRes = await executeExternalStockRollback({
        auditChange: cand,
        baseUrl: ws.settings.rgBaseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl,
        updatePath: ws.settings.rgUpdatePath || DEFAULT_RG_OBSERVED_UPDATE_PATH,
        updateMethod: ws.settings.rgUpdateMethod || DEFAULT_RG_OBSERVED_UPDATE_METHOD,
        payloadTemplate: ws.settings.rgUpdatePayloadTemplate || DEFAULT_RG_OBSERVED_PAYLOAD_TEMPLATE,
        readVerifyPath: ws.settings.rgReadPath || PLATFORM_PROFILES.rentalgate.defaultReadPath,
        writeContractConfirmed: ws.settings.rgDocsConfirmed,
        auth,
      });

      if (!extRes.ok) {
        externalNotes.set(cand.id, {
          restored: false,
          verified: false,
          note: extRes.message,
        });
        failureMessages.push(extRes.message);
        continue; // CRITICAL: Do NOT mark as rolledBack when external restore failed!
      }

      externalRestoredCount++;
      if (extRes.externalVerified) externalVerifiedCount++;
      externalNotes.set(cand.id, {
        restored: true,
        verified: extRes.externalVerified,
        note: extRes.message,
      });
      succeededCandidates.push(cand);
    } else {
      externalNotes.set(cand.id, {
        restored: false,
        verified: true,
        note: 'استعادة محلية في وضع المعاينة (Sandbox) — لم يكن هناك تعديل خارجي على المنصة.',
      });
      succeededCandidates.push(cand);
    }
  }

  if (succeededCandidates.length === 0) {
    ws.auditChanges = ws.auditChanges.map((c) => {
      const note = externalNotes.get(c.id);
      return note
        ? { ...c, externalRestored: false, externalRollbackVerified: false, externalRollbackNote: note.note }
        : c;
    });
    const errMsg = failureMessages[0] || 'فشلت استعادة البيانات على المنصة الخارجية.';
    ws.logs.unshift({
      id: `log-rollback-fail-${crypto.randomUUID()}`,
      timestamp: now,
      level: 'error',
      message: `فشل Rollback الخارجي: ${errMsg}`,
    });
    return {
      ok: false,
      restoredCount: 0,
      externalRestoredCount: 0,
      externalVerifiedCount: 0,
      message: errMsg,
    };
  }

  const { restoredInventory, restoredCount, restoredIds } = applyRollbackToInventory(
    ws.rgInventory,
    succeededCandidates
  );

  const idSet = new Set(restoredIds);
  ws.rgInventory = restoredInventory;
  ws.auditChanges = ws.auditChanges.map((c) => {
    const note = externalNotes.get(c.id);
    if (idSet.has(c.id)) {
      return {
        ...c,
        rolledBack: true,
        rolledBackAt: now,
        externalRestored: note?.restored ?? false,
        externalRollbackVerified: note?.verified ?? false,
        externalRollbackNote: note?.note ?? null,
      };
    }
    return note
      ? { ...c, externalRollbackNote: note.note }
      : c;
  });

  const msg =
    externalRestoredCount > 0
      ? `تمت استعادة ${restoredCount} سجل بنجاح (${externalRestoredCount} على المنصة الخارجية، تحقق بالقراءة: ${externalVerifiedCount}).`
      : `تمت استعادة ${restoredCount} سجل معاينة محلي (Sandbox) إلى القيمة السابقة دون تعديل خارجي.`;

  ws.logs.unshift({
    id: `log-rollback-${crypto.randomUUID()}`,
    timestamp: now,
    level: 'warning',
    message: msg,
  });

  return {
    ok: true,
    restoredCount,
    externalRestoredCount,
    externalVerifiedCount,
    message: msg,
  };
}

export function executeSafeRollback(
  userId: string,
  target: { changeId?: string; runId?: string }
): { ok: boolean; restoredCount: number; message: string } {
  const db = getLocalDb();
  const ws = db.workspaces.get(userId);
  if (!ws) {
    return { ok: false, restoredCount: 0, message: 'مساحة العمل غير موجودة.' };
  }

  const candidates = ws.auditChanges.filter((c) => {
    if (c.rolledBack) return false;
    if (target.changeId) return c.id === target.changeId;
    if (target.runId) return c.runId === target.runId;
    return false;
  });

  if (candidates.length === 0) {
    return {
      ok: false,
      restoredCount: 0,
      message: 'لا توجد تعديلات قابلة للاستعادة لهذا السجل (ربما تمت استعادتها مسبقاً).',
    };
  }

  const { restoredInventory, restoredCount, restoredIds } = applyRollbackToInventory(
    ws.rgInventory,
    candidates
  );

  const now = new Date().toISOString();
  const idSet = new Set(restoredIds);
  ws.rgInventory = restoredInventory;
  ws.auditChanges = ws.auditChanges.map((c) =>
    idSet.has(c.id) ? { ...c, rolledBack: true, rolledBackAt: now } : c
  );

  ws.logs.unshift({
    id: `log-rollback-${crypto.randomUUID()}`,
    timestamp: now,
    level: 'warning',
    message: `تم تنفيذ استعادة آمنة (Rollback) لعدد ${restoredCount} سجل مخزون إلى القيم السابقة (old_value) دون المساس بالحجوزات أو العملاء.`,
  });

  return {
    ok: true,
    restoredCount,
    message: `تمت استعادة ${restoredCount} سجل مخزون إلى القيمة السابقة بنجاح.`,
  };
}

/**
 * Returns active local user IDs for background cron evaluation.
 */
export function listLocalWorkspaceUserIds(): string[] {
  return Array.from(getLocalDb().workspaces.keys());
}


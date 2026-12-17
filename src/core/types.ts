export type AuthScheme =
  | 'bearer'
  | 'basic'
  | 'token'
  | 'x-api-key'
  | 'custom'
  | 'cookie'
  | 'oauth'
  | 'raw-authorization'
  | 'unverified';

export type LanguageCode = 'ar' | 'en';

export type ConnectionState = 'unconfigured' | 'testing' | 'connected' | 'expired' | 'error';

export type OperationMode = 'sandbox' | 'live';

export type PlatformId = 'maqam' | 'rentalgate';

export type DataSourceProvenance = 'live_api' | 'preview_seed';

export type CarMappingStatus =
  | 'Matched'
  | 'Unmatched'
  | 'Possible Match'
  | 'Conflict'
  | 'Needs Review';

export type BranchMatchBasis =
  | 'official_id'
  | 'company_city_address'
  | 'manual_verified'
  | 'unmatched';

export interface MaqamFieldMapping {
  itemsPath: string;
  carIdField: string;
  carNameField: string;
  branchIdField: string;
  branchNameField: string;
  availableCountField: string;
  modelYearField: string;
  categoryField: string;
  totalPagesPath: string;
  confirmed: boolean;
}

export interface RentalGateEndpointConfig {
  readInventoryPath: string;
  readMethod: 'GET' | 'POST';
  updateInventoryPath: string;
  updateMethod: 'PUT' | 'PATCH' | 'POST';
  updateBodyTemplate: string; // e.g. '{"branchId":"{{branchId}}","carId":"{{carId}}","quantity":{{quantity}}}'
  itemsPath: string;
  carIdField: string;
  carNameField: string;
  branchIdField: string;
  branchNameField: string;
  quantityField: string;
  modelYearField: string;
  categoryField: string;
  docsConfirmed: boolean;
}

export interface ApiConnectionConfig {
  baseUrl: string;
  endpointPath: string;
  authScheme: AuthScheme;
  customHeaderName: string;
  token: string;
  status: ConnectionState;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastHttpStatus: number | null;
}

export interface BranchRecord {
  id: string;
  name: string;
  platform?: PlatformId;
  nameAr?: string | null;
  nameEn?: string | null;
  city?: string | null;
  address?: string | null;
  status?: string | null;
  companyId?: string | null;
  companyName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  dataSource?: DataSourceProvenance;
  rawPayload?: Record<string, unknown> | null;
  lastSyncedAt?: string | null;
}

export interface CarRecord {
  id: string;
  name: string;
  modelYear: string | null;
  category: string | null;
  aliases?: string[];
  // Phase 3 comprehensive fields (strictly nullable when absent from API response)
  platform?: PlatformId;
  branchId?: string | null;
  branchName?: string | null;
  companyCarBranchId?: string | null; // e.g., Rental Gate PATCH /company-car-branches/{id}/edit-stock record ID
  companyId?: string | null;
  companyName?: string | null;
  brand?: string | null;
  model?: string | null;
  nameAr?: string | null;
  nameEn?: string | null;
  carType?: string | null;
  transmission?: string | null;
  fuelType?: string | null;
  seats?: number | null;
  doors?: number | null;
  color?: string | null;
  plateNumber?: string | null;
  dailyPrice?: number | null;
  weeklyPrice?: number | null;
  monthlyPrice?: number | null;
  availability?: boolean | string | null;
  currentStock?: number | null;
  newStock?: number | null;
  description?: string | null;
  images?: string[];
  activeStatus?: string | null;
  fieldProvenance?: Record<string, string>;
  rawPayload?: Record<string, unknown> | null;
  dataSource?: DataSourceProvenance;
  lastSyncedAt?: string | null;
  updatedAt?: string | null;
}

export interface InventoryRecord {
  branchId: string;
  branchName: string;
  carId: string;
  carName: string;
  modelYear: string | null;
  category: string | null;
  availableCount: number;
  updatedAt?: string | null;
  dataSource?: DataSourceProvenance;
}

export interface BranchMapping {
  maqamBranchId: string;
  maqamBranchName: string;
  rgBranchId: string;
  rgBranchName: string;
  confirmed: boolean;
  updatedAt: string;
  officialLinkId?: string | null;
  companyName?: string | null;
  city?: string | null;
  matchBasis?: BranchMatchBasis;
  confidenceScore?: number;
  matchReason?: string;
}

export interface CarMapping {
  maqamCarId: string;
  maqamCarName: string;
  maqamYear: string | null;
  maqamCategory: string | null;
  rgCarId: string;
  rgCarName: string;
  rgYear: string | null;
  rgCategory: string | null;
  confirmed: boolean;
  confidenceScore: number;
  matchReason: string;
  updatedAt: string;
  // Phase 4 mapping engine fields
  status?: CarMappingStatus;
  officialLinkId?: string | null;
  companyId?: string | null;
  branchId?: string | null;
  rejected?: boolean;
}

export interface SynonymEntry {
  id: string;
  canonical: string;
  aliases: string[];
}

export type SyncRowStatus =
  | 'updated'
  | 'unchanged'
  | 'unmatched_car'
  | 'unmatched_branch'
  | 'connection_error'
  | 'auth_error'
  | 'skipped_safety'
  | 'rg_only_preserved';

export interface DryRunItem {
  syncKey: string;
  maqamBranchId: string;
  maqamBranchName: string;
  rgBranchId: string | null;
  rgBranchName: string | null;
  maqamCarId: string;
  maqamCarName: string;
  rgCarId: string | null;
  rgCarName: string | null;
  currentRgCount: number | null;
  maqamCount: number;
  targetCount: number | null;
  diff: number | null;
  willUpdate: boolean;
  status: SyncRowStatus;
  reason: string;
}

export interface InventoryComparisonRow {
  comparisonKey: string;
  maqamCarId: string;
  maqamCarName: string;
  rgCarId: string | null;
  rgCarName: string | null;
  maqamBranchId: string;
  maqamBranchName: string;
  rgBranchId: string | null;
  rgBranchName: string | null;
  sourceStock: number;
  targetStock: number | null;
  stockDiff: number | null;
  lastUpdatedAt: string | null;
  mappingStatus: CarMappingStatus;
  branchConfirmed: boolean;
  carConfirmed: boolean;
  proposedAction: 'update' | 'no_change' | 'blocked_unconfirmed' | 'blocked_write_unconfirmed';
  proposedReason: string;
  dataSource: DataSourceProvenance;
}

export interface SyncAuditChange {
  id: string;
  operationId?: string;
  runId: string;
  recordedAt: string;
  platform?: PlatformId;
  recordId?: string | null;
  userId?: string | null;
  branchId: string;
  branchName: string;
  carId: string;
  carName: string;
  oldValue: number;
  newValue: number;
  rolledBack: boolean;
  rolledBackAt: string | null;
  externalRestored?: boolean;
  externalRollbackVerified?: boolean;
  externalRollbackNote?: string | null;
  mode: OperationMode;
  verifiedByReadBack: boolean;
}

export interface SyncCheckpoint {
  autoSyncEnabled: boolean;
  paused: boolean;
  intervalMinutes: number;
  cronSchedule: string;
  lastRunAt: string | null;
  lastSuccessfulSyncAt: string | null;
  nextScheduledAt: string | null;
  lastCheckpointCursor: string | null;
  incrementalSince: string | null;
  inProgress: boolean;
  lockOwner: string | null;
  lastTrigger: 'manual' | 'cron' | 'extension' | 'none';
  lastError: string | null;
}

export interface PlatformAuthStatusSnapshot {
  service: PlatformId;
  label: string;
  baseUrl: string;
  configured: boolean;
  credentialSource: 'env' | 'encrypted_vault' | 'runtime_memory' | 'none';
  encryptedAtRest?: boolean;
  encryptionAlgorithm?: 'AES-256-GCM' | 'none';
  authScheme: AuthScheme;
  customHeaderName: string | null;
  tokenHintMasked: string;
  hasSessionCookie: boolean;
  tokenFormatValid: boolean;
  formatWarning: string | null;
  tokenExpiredAlert: boolean;
  lastAuthStatus: ConnectionState;
  lastHttpStatus: number | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export type DiscoveryResourceType =
  | 'branches'
  | 'companies'
  | 'cars'
  | 'car_details'
  | 'inventory'
  | 'availability'
  | 'openapi';

export interface DiscoveredEndpointRecord {
  id: string;
  service: PlatformId;
  resourceType: DiscoveryResourceType;
  method: 'GET';
  baseUrl: string;
  path: string;
  validatedUrl: string | null;
  queryParams: Record<string, string>;
  paginationParams: {
    pageParam: string;
    sizeParam: string;
    format: string;
    totalPages: number | null;
  };
  status: 'verified' | 'auth_required' | 'not_found' | 'failed';
  httpStatus: number | null;
  recordsSampled: number;
  sampleFields: string[];
  source: 'verified_registry' | 'openapi_spec' | 'user_input' | 'derived';
  reason: string;
  checkedAt: string;
}

export interface DiscoveryWorkflowStep {
  stepNumber: number;
  key: string;
  titleAr: string;
  titleEn: string;
  status: 'pending' | 'running' | 'completed' | 'warning' | 'failed' | 'skipped';
  detail: string;
  completedAt: string | null;
}

export interface DiscoveryWorkflowRun {
  runId: string;
  service: PlatformId;
  startedAt: string;
  finishedAt: string | null;
  overallStatus: 'running' | 'completed' | 'partial' | 'auth_required' | 'failed';
  steps: DiscoveryWorkflowStep[];
  endpointsDiscovered: DiscoveredEndpointRecord[];
  branchesImported: number;
  carsImported: number;
  pagesRetrieved: number;
  autoMatchedBranches: number;
  autoMatchedCars: number;
  preservedExistingData: boolean;
  missingRequirements: string[];
}

export interface DeploymentCommitInfo {
  sha: string;
  shortSha: string;
  message: string;
  branch: string;
  author: string;
  committedAt: string;
}

export interface DeploymentRecord {
  id: string;
  environment: 'production' | 'preview' | 'local';
  status: 'READY' | 'BUILDING' | 'ERROR' | 'QUEUED' | 'CANCELED' | 'UNCONFIGURED';
  branch: string;
  commitSha: string;
  commitMessage: string;
  url: string | null;
  createdAt: string;
  buildError: string | null;
  source: 'vercel_api' | 'github_api' | 'runtime_env' | 'git_local';
}

export interface DeploymentCenterStatus {
  githubConnected: boolean;
  vercelConnected: boolean;
  autoDeployEnabled: boolean;
  repository: string | null;
  productionBranch: string;
  previewDeploymentsEnabled: boolean;
  ciWorkflowPath: string;
  lastCommit: DeploymentCommitInfo | null;
  lastDeployment: DeploymentRecord | null;
  deployments: DeploymentRecord[];
  buildCheckNote: string;
  checkedAt: string;
}

export interface BackupSnapshotRecord {
  id: string;
  createdAt: string;
  reason: string;
  maqamBranchesCount: number;
  rgBranchesCount: number;
  maqamCarsCount: number;
  rgCarsCount: number;
  branchMappingsCount: number;
  carMappingsCount: number;
}

export interface ApiHealthSnapshot {
  id: string;
  service: PlatformId;
  method: string;
  endpointUrl: string;
  httpStatus: number | null;
  category: string;
  ok: boolean;
  latencyMs: number;
  pagesFetched: number;
  itemsFetched: number;
  checkedAt: string;
  summary: string;
}

export interface StructuredErrorLog {
  id: string;
  timestamp: string;
  service: PlatformId | 'system';
  method: string;
  endpoint: string;
  httpStatus: number | null;
  category: string;
  message: string;
  resolutionHint: string;
}

export interface SyncReportRow {
  id: string;
  timestamp: string;
  branchName: string;
  maqamCarName: string;
  rgCarName: string;
  previousRgCount: number | null;
  newMaqamCount: number | null;
  diff: number | null;
  status: SyncRowStatus;
  failureReason: string | null;
  verifiedByReadBack: boolean;
}

export interface SyncRunSummary {
  runId: string;
  startedAt: string;
  finishedAt: string;
  mode: OperationMode;
  isDryRun: boolean;
  isSingleCarTest: boolean;
  updatedCount: number;
  unchangedCount: number;
  unmatchedCarsCount: number;
  unmatchedBranchesCount: number;
  errorCount: number;
  skippedSafetyCount: number;
  rows: SyncReportRow[];
}

export interface OperationLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface PreFlightTestResult {
  id: number;
  title: string;
  status: 'idle' | 'running' | 'passed' | 'failed' | 'warning';
  detail: string;
  checkedAt: string | null;
}

export interface PersistedSyncState {
  mode: OperationMode;
  maqamConnection: ApiConnectionConfig;
  rgConnection: ApiConnectionConfig;
  maqamFields: MaqamFieldMapping;
  rgEndpoints: RentalGateEndpointConfig;
  maqamBranches: BranchRecord[];
  rgBranches: BranchRecord[];
  maqamCars: CarRecord[];
  rgCars: CarRecord[];
  maqamInventory: InventoryRecord[];
  rgInventory: InventoryRecord[];
  branchMappings: BranchMapping[];
  carMappings: CarMapping[];
  synonyms: SynonymEntry[];
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  lastSyncAt: string | null;
  nextSyncAt: string | null;
  singleCarTestPassed: boolean;
  singleCarTestDetail: string | null;
  syncHistory: SyncRunSummary[];
  logs: OperationLogEntry[];
}

export type AuthScheme = 'bearer' | 'token' | 'x-api-key' | 'custom';

export type ConnectionState = 'unconfigured' | 'testing' | 'connected' | 'expired' | 'error';

export type OperationMode = 'sandbox' | 'live';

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
  city?: string;
}

export interface CarRecord {
  id: string;
  name: string;
  modelYear: string | null;
  category: string | null;
  aliases?: string[];
}

export interface InventoryRecord {
  branchId: string;
  branchName: string;
  carId: string;
  carName: string;
  modelYear: string | null;
  category: string | null;
  availableCount: number;
}

export interface BranchMapping {
  maqamBranchId: string;
  maqamBranchName: string;
  rgBranchId: string;
  rgBranchName: string;
  confirmed: boolean;
  updatedAt: string;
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

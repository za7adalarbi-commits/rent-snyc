-- ============================================================================
-- Al Maqam ↔ Rental Gate Inventory Integration | Supabase PostgreSQL Schema + RLS
-- ============================================================================
-- سياسة الأمان الإلزامية:
-- لا توجد أي أعمدة لتخزين توكنات أو Cookies لمنصة المقام أو Rental Gate في قاعدة البيانات.
-- تُدار بيانات المصادقة حصرياً عبر متغيرات البيئة على الخادم (Server-Only Env Vars).
-- جميع الجداول محمية بـ Row Level Security (RLS) بحيث لا يرى كل مستخدم إلا بياناته.
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. إعدادات المستخدم (بدون أي توكنات)
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  auto_sync_interval_minutes integer not null default 15 check (auto_sync_interval_minutes >= 5 and auto_sync_interval_minutes <= 1440),
  maqam_base_url text not null default 'https://elmakam.net/api',
  maqam_endpoint_path text not null default '/cars/admin-filter/availability-count',
  maqam_branches_path text not null default '',
  maqam_openapi_path text not null default '',
  maqam_page_size integer not null default 50 check (maqam_page_size >= 10 and maqam_page_size <= 200),
  rg_base_url text not null default 'https://api.rentalgate.net/api',
  rg_read_path text not null default '/cars/search',
  rg_branches_path text not null default '',
  rg_openapi_path text not null default '',
  rg_page_size integer not null default 20 check (rg_page_size >= 10 and rg_page_size <= 200),
  rg_update_path text not null default '/company-car-branches/{id}/edit-stock',
  rg_update_method text not null default 'PATCH' check (rg_update_method in ('PUT', 'PATCH', 'POST')),
  rg_update_payload_template text not null default '{"newStock": {{newStock}}}',
  rg_docs_confirmed boolean not null default false,
  single_car_test_passed boolean not null default false,
  single_car_test_detail text,
  updated_at timestamptz not null default now()
);

-- 2. الأجهزة المتصلة (إضافات Chrome المرتبطة بكل جهاز — بدون توكنات)
create table if not exists public.connected_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null,
  browser_info text not null default 'Google Chrome (Manifest V3)',
  pairing_key_hash text not null unique,
  pairing_key_prefix text not null,
  auto_sync_enabled boolean not null default false,
  maqam_status text not null default 'unconfigured' check (maqam_status in ('unconfigured', 'connected', 'expired', 'error')),
  rg_status text not null default 'unconfigured' check (rg_status in ('unconfigured', 'connected', 'expired', 'error')),
  last_heartbeat_at timestamptz,
  last_sync_at timestamptz,
  next_sync_at timestamptz,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_connected_devices_user on public.connected_devices(user_id);

-- 3. فروع المنصتين بشكل مستقل ومنفصل حسب المصدر (Phase 2)
create table if not exists public.platform_branches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('maqam', 'rentalgate')),
  external_branch_id text not null,
  name_ar text,
  name_en text,
  city text,
  address text,
  status text,
  company_id text,
  company_name text,
  contact_phone text,
  contact_email text,
  data_source text not null default 'live_api' check (data_source in ('live_api', 'preview_seed')),
  raw_payload jsonb,
  last_synced_at timestamptz not null default now(),
  unique(user_id, platform, external_branch_id)
);

create index if not exists idx_platform_branches_user_platform on public.platform_branches(user_id, platform);

-- 4. سيارات المنصتين بجميع التفاصيل والحقول الديناميكية ومصدر كل حقل (Phase 3)
create table if not exists public.platform_cars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('maqam', 'rentalgate')),
  external_car_id text not null,
  external_branch_id text,
  branch_name text,
  company_id text,
  company_name text,
  brand text,
  model text,
  model_year text,
  name_ar text,
  name_en text,
  category text,
  car_type text,
  transmission text,
  fuel_type text,
  seats integer,
  doors integer,
  color text,
  plate_number text,
  daily_price numeric(12, 2),
  weekly_price numeric(12, 2),
  monthly_price numeric(12, 2),
  availability text,
  current_stock integer,
  new_stock integer,
  description text,
  images jsonb not null default '[]'::jsonb,
  active_status text,
  field_provenance jsonb not null default '{}'::jsonb,
  raw_payload jsonb,
  data_source text not null default 'live_api' check (data_source in ('live_api', 'preview_seed')),
  source_updated_at timestamptz,
  last_synced_at timestamptz not null default now(),
  unique(user_id, platform, external_car_id)
);

create index if not exists idx_platform_cars_user_platform on public.platform_cars(user_id, platform);

-- 5. مطابقة الفروع (لا تعتمد على تشابه الاسم وحده: تدعم المعرف الرسمي والشركة والمدينة والعنوان)
create table if not exists public.branch_mappings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  maqam_branch_id text not null,
  maqam_branch_name text not null,
  rg_branch_id text not null,
  rg_branch_name text not null,
  official_link_id text,
  company_name text,
  city text,
  match_basis text not null default 'manual_verified' check (match_basis in ('official_id', 'company_city_address', 'manual_verified', 'unmatched')),
  confidence_score integer not null default 100 check (confidence_score >= 0 and confidence_score <= 100),
  match_reason text not null default '',
  confirmed boolean not null default false,
  updated_at timestamptz not null default now(),
  unique(user_id, maqam_branch_id)
);

create index if not exists idx_branch_mappings_user on public.branch_mappings(user_id);

-- 6. مطابقة أسماء وفئات السيارات بالحالات الخمس (Matched / Unmatched / Possible Match / Conflict / Needs Review)
create table if not exists public.car_mappings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  maqam_car_id text not null,
  maqam_car_name text not null,
  maqam_year text,
  maqam_category text,
  rg_car_id text not null,
  rg_car_name text not null,
  rg_year text,
  rg_category text,
  status text not null default 'Needs Review' check (status in ('Matched', 'Unmatched', 'Possible Match', 'Conflict', 'Needs Review')),
  official_link_id text,
  company_id text,
  branch_id text,
  rejected boolean not null default false,
  confirmed boolean not null default false,
  confidence_score integer not null default 100 check (confidence_score >= 0 and confidence_score <= 100),
  match_reason text not null default '',
  updated_at timestamptz not null default now(),
  unique(user_id, maqam_car_id)
);

create index if not exists idx_car_mappings_user on public.car_mappings(user_id);

-- 7. قاموس مرادفات أسماء السيارات (عربي / إنجليزي)
create table if not exists public.car_synonyms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  canonical text not null,
  aliases text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique(user_id, canonical)
);

-- 8. حالة الجدولة ونقطة الاستئناف (Sync Checkpoints & Distributed Lock — Phase 7)
create table if not exists public.sync_checkpoints (
  user_id uuid primary key references auth.users(id) on delete cascade,
  auto_sync_enabled boolean not null default true,
  paused boolean not null default false,
  interval_minutes integer not null default 15 check (interval_minutes >= 5 and interval_minutes <= 1440),
  cron_schedule text not null default '*/15 * * * *',
  last_run_at timestamptz,
  last_successful_sync_at timestamptz,
  next_scheduled_at timestamptz,
  last_checkpoint_cursor text,
  incremental_since timestamptz,
  in_progress boolean not null default false,
  lock_owner text,
  last_trigger text not null default 'none' check (last_trigger in ('manual', 'cron', 'extension', 'none')),
  last_error text,
  updated_at timestamptz not null default now()
);

-- 9. سجل المزامنات التاريخي
create table if not exists public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.connected_devices(id) on delete set null,
  device_name text not null default 'Backend Cron / Dashboard',
  started_at timestamptz not null,
  finished_at timestamptz not null,
  is_dry_run boolean not null default false,
  is_single_car_test boolean not null default false,
  updated_count integer not null default 0,
  unchanged_count integer not null default 0,
  unmatched_cars_count integer not null default 0,
  unmatched_branches_count integer not null default 0,
  error_count integer not null default 0,
  skipped_safety_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_sync_runs_user_created on public.sync_runs(user_id, created_at desc);

-- 10. نتائج التحديثات التفصيلية لكل سيارة في كل مزامنة
create table if not exists public.sync_results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.sync_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  recorded_at timestamptz not null default now(),
  branch_name text not null,
  maqam_car_name text not null,
  rg_car_name text not null,
  previous_rg_count integer,
  new_maqam_count integer,
  diff integer,
  status text not null check (
    status in (
      'updated',
      'unchanged',
      'unmatched_car',
      'unmatched_branch',
      'connection_error',
      'auth_error',
      'skipped_safety',
      'rg_only_preserved'
    )
  ),
  failure_reason text,
  verified_by_read_back boolean not null default false
);

create index if not exists idx_sync_results_run on public.sync_results(run_id);
create index if not exists idx_sync_results_user on public.sync_results(user_id, recorded_at desc);

-- 11. سجل تغييرات القيم القديمة والجديدة ودعم الاستعادة (Rollback / Audit — Phase 8)
create table if not exists public.sync_audit_changes (
  id uuid primary key default gen_random_uuid(),
  operation_id text,
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id text not null,
  platform text not null default 'rentalgate' check (platform in ('maqam', 'rentalgate')),
  record_id text,
  branch_id text not null,
  branch_name text not null,
  car_id text not null,
  car_name text not null,
  old_value integer not null,
  new_value integer not null,
  rolled_back boolean not null default false,
  rolled_back_at timestamptz,
  external_restored boolean not null default false,
  external_rollback_verified boolean not null default false,
  external_rollback_note text,
  mode text not null default 'sandbox' check (mode in ('sandbox', 'live')),
  verified_by_read_back boolean not null default false,
  recorded_at timestamptz not null default now()
);

create index if not exists idx_sync_audit_changes_user on public.sync_audit_changes(user_id, recorded_at desc);

-- 12. لقطات صحة واجهات API (API Health — Phase 9)
create table if not exists public.api_health_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  service text not null check (service in ('maqam', 'rentalgate')),
  method text not null default 'GET',
  endpoint_url text not null,
  http_status integer,
  category text not null default 'none',
  ok boolean not null default false,
  latency_ms integer not null default 0,
  pages_fetched integer not null default 0,
  items_fetched integer not null default 0,
  summary text not null default '',
  checked_at timestamptz not null default now()
);

create index if not exists idx_api_health_user on public.api_health_snapshots(user_id, checked_at desc);

-- 13. سجل الأخطاء المهيكلة والمنقّحة (Error Logs — Phase 9)
create table if not exists public.error_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  service text not null check (service in ('maqam', 'rentalgate', 'system')),
  method text not null default 'GET',
  endpoint text not null default '/',
  http_status integer,
  category text not null default 'server_error',
  message text not null,
  resolution_hint text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_error_logs_user on public.error_logs(user_id, created_at desc);

-- 14. تاريخ العمليات العام (منقّح دائماً من أي توكنات)
create table if not exists public.operation_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.connected_devices(id) on delete set null,
  level text not null check (level in ('info', 'success', 'warning', 'error')),
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_operation_logs_user on public.operation_logs(user_id, created_at desc);

-- ============================================================================
-- تفعيل Row Level Security (RLS) على جميع الجداول (14 جدولاً)
-- ============================================================================
alter table public.user_settings enable row level security;
alter table public.connected_devices enable row level security;
alter table public.platform_branches enable row level security;
alter table public.platform_cars enable row level security;
alter table public.branch_mappings enable row level security;
alter table public.car_mappings enable row level security;
alter table public.car_synonyms enable row level security;
alter table public.sync_checkpoints enable row level security;
alter table public.sync_runs enable row level security;
alter table public.sync_results enable row level security;
alter table public.sync_audit_changes enable row level security;
alter table public.api_health_snapshots enable row level security;
alter table public.error_logs enable row level security;
alter table public.operation_logs enable row level security;

create policy "Users manage own settings" on public.user_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own devices" on public.connected_devices
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own platform branches" on public.platform_branches
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own platform cars" on public.platform_cars
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own branch mappings" on public.branch_mappings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own car mappings" on public.car_mappings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own car synonyms" on public.car_synonyms
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own sync checkpoints" on public.sync_checkpoints
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users read/insert own sync runs" on public.sync_runs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users read/insert own sync results" on public.sync_results
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own sync audit changes" on public.sync_audit_changes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own api health snapshots" on public.api_health_snapshots
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own error logs" on public.error_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users read/insert own operation logs" on public.operation_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- Phase 12-13 Tables (15-18): Encrypted Vault, Auto-Discovery & Backups
-- ============================================================================

-- 15. خزنة بيانات الاعتماد المشفرة (AES-256-GCM Ciphertext ONLY — ممنوع تخزين توكنات خام!)
create table if not exists public.platform_credentials_encrypted (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('maqam', 'rentalgate')),
  auth_scheme text not null default 'unverified',
  custom_header_name text,
  token_mask text not null default 'غير مُدخل',
  has_token boolean not null default false,
  has_cookie boolean not null default false,
  encrypted_payload text not null,
  iv text not null,
  auth_tag text not null,
  key_version integer not null default 1,
  updated_at timestamptz not null default now(),
  unique(user_id, platform)
);

create index if not exists idx_platform_creds_user on public.platform_credentials_encrypted(user_id);

-- 16. مسارات API المكتشفة تلقائياً لكل منصة (Automatic Discovery Engine)
create table if not exists public.discovered_endpoints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('maqam', 'rentalgate')),
  resource_type text not null,
  method text not null default 'GET' check (method = 'GET'),
  base_url text not null,
  path text not null,
  validated_url text,
  query_params jsonb not null default '{}'::jsonb,
  pagination_params jsonb not null default '{}'::jsonb,
  status text not null default 'failed',
  http_status integer,
  records_sampled integer not null default 0,
  sample_fields jsonb not null default '[]'::jsonb,
  source text not null default 'verified_registry',
  reason text not null default '',
  checked_at timestamptz not null default now(),
  unique(user_id, platform, resource_type, path)
);

create index if not exists idx_discovered_endpoints_user on public.discovered_endpoints(user_id, platform);

-- 17. سجل دورات الاكتشاف والسحب التلقائي (10-Step Automatic Discovery Runs)
create table if not exists public.discovery_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('maqam', 'rentalgate')),
  overall_status text not null default 'failed',
  branches_imported integer not null default 0,
  cars_imported integer not null default 0,
  pages_retrieved integer not null default 0,
  auto_matched_branches integer not null default 0,
  auto_matched_cars integer not null default 0,
  steps jsonb not null default '[]'::jsonb,
  missing_requirements jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists idx_discovery_runs_user on public.discovery_runs(user_id, started_at desc);

-- 18. لقطات النسخ الاحتياطي التلقائي قبل أي تحديث كبير (Backup & Data Recovery Strategy)
create table if not exists public.workspace_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null,
  snapshot_payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_workspace_backups_user on public.workspace_backups(user_id, created_at desc);

alter table public.platform_credentials_encrypted enable row level security;
alter table public.discovered_endpoints enable row level security;
alter table public.discovery_runs enable row level security;
alter table public.workspace_backups enable row level security;

create policy "Users manage own encrypted credentials" on public.platform_credentials_encrypted
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own discovered endpoints" on public.discovered_endpoints
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own discovery runs" on public.discovery_runs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own workspace backups" on public.workspace_backups
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);


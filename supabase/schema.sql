-- ============================================================================
-- Maqam – Rental Gate Inventory Sync | Supabase PostgreSQL Schema + RLS
-- ============================================================================
-- سياسة الأمان الإلزامية:
-- لا توجد أي أعمدة لتخزين توكنات المقام أو Rental Gate في قاعدة البيانات.
-- تبقى التوكنات محلياً داخل إضافة Chrome (chrome.storage.local) على جهاز المستخدم فقط.
-- جميع الجداول محمية بـ Row Level Security (RLS) بحيث لا يرى كل مستخدم إلا بياناته.
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. إعدادات المستخدم (بدون أي توكنات)
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  auto_sync_interval_minutes integer not null default 15 check (auto_sync_interval_minutes >= 5 and auto_sync_interval_minutes <= 1440),
  maqam_base_url text not null default 'https://elmakam.net/api/',
  maqam_endpoint_path text not null default 'cars/admin-filter/availability-count',
  rg_base_url text not null default 'https://api.rentalgate.net/api/',
  rg_read_path text not null default '',
  rg_update_path text not null default '',
  rg_update_method text not null default 'PUT' check (rg_update_method in ('PUT', 'PATCH', 'POST')),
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

-- 3. مطابقة الفروع
create table if not exists public.branch_mappings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  maqam_branch_id text not null,
  maqam_branch_name text not null,
  rg_branch_id text not null,
  rg_branch_name text not null,
  confirmed boolean not null default false,
  updated_at timestamptz not null default now(),
  unique(user_id, maqam_branch_id)
);

create index if not exists idx_branch_mappings_user on public.branch_mappings(user_id);

-- 4. مطابقة أسماء وفئات السيارات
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
  confirmed boolean not null default false,
  confidence_score integer not null default 100 check (confidence_score >= 0 and confidence_score <= 100),
  match_reason text not null default '',
  updated_at timestamptz not null default now(),
  unique(user_id, maqam_car_id)
);

create index if not exists idx_car_mappings_user on public.car_mappings(user_id);

-- 5. قاموس مرادفات أسماء السيارات (عربي / إنجليزي)
create table if not exists public.car_synonyms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  canonical text not null,
  aliases text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique(user_id, canonical)
);

-- 6. سجل المزامنات التاريخي
create table if not exists public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.connected_devices(id) on delete set null,
  device_name text not null default 'Chrome Extension',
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

-- 7. نتائج التحديثات التفصيلية لكل سيارة في كل مزامنة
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

-- 8. تاريخ العمليات والأخطاء (منقّح دائماً من أي توكنات)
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
-- تفعيل Row Level Security (RLS) على جميع الجداول
-- ============================================================================
alter table public.user_settings enable row level security;
alter table public.connected_devices enable row level security;
alter table public.branch_mappings enable row level security;
alter table public.car_mappings enable row level security;
alter table public.car_synonyms enable row level security;
alter table public.sync_runs enable row level security;
alter table public.sync_results enable row level security;
alter table public.operation_logs enable row level security;

-- سياسات الحماية: كل مستخدم مسجّل يدير بياناته فقط (auth.uid() = user_id)
create policy "Users manage own settings" on public.user_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own devices" on public.connected_devices
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own branch mappings" on public.branch_mappings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own car mappings" on public.car_mappings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own car synonyms" on public.car_synonyms
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users read/insert own sync runs" on public.sync_runs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users read/insert own sync results" on public.sync_results
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users read/insert own operation logs" on public.operation_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

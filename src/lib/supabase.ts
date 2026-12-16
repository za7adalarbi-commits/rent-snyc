import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function getSupabaseConfig() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  const isPlaceholder = (v: string) =>
    !v || v.includes('YOUR-PROJECT-REF') || v.includes('YOUR_SUPABASE_');

  return {
    url,
    anonKey,
    serviceKey,
    configured: !isPlaceholder(url) && !isPlaceholder(anonKey),
    hasServiceRole: !isPlaceholder(url) && !isPlaceholder(serviceKey),
  };
}

/**
 * Creates a Supabase client scoped to an authenticated user's JWT so Row Level Security (RLS)
 * is strictly enforced on every query.
 */
export function createSupabaseUserClient(accessToken?: string): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return null;

  return createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: accessToken
      ? { headers: { Authorization: `Bearer ${accessToken}` } }
      : undefined,
  });
}

/**
 * Creates a server-only Supabase client for verifying hashed Chrome Extension device keys.
 * Every query using this client MUST filter explicitly by verified device.user_id.
 */
export function createSupabaseServiceClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.hasServiceRole) return null;

  return createClient(cfg.url, cfg.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

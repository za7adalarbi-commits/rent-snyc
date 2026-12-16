import { NextResponse } from 'next/server';
import { getSupabaseConfig } from '@/lib/supabase';

export async function GET() {
  const sb = getSupabaseConfig();
  return NextResponse.json({
    ok: true,
    service: 'Maqam – Rental Gate Inventory Sync',
    version: '2.0.0',
    storageMode: sb.configured ? 'supabase' : 'local',
    supabaseConfigured: sb.configured,
    vercelCronUsed: false,
    tokenStoragePolicy: 'chrome-extension-local-only',
  });
}

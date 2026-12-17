import { NextResponse } from 'next/server';
import { getSupabaseConfig } from '@/lib/supabase';

export async function GET() {
  const sb = getSupabaseConfig();
  return NextResponse.json({
    ok: true,
    service: 'Al Maqam ↔ Rental Gate Inventory Integration',
    version: '3.0.0',
    storageMode: sb.configured ? 'supabase' : 'local',
    supabaseConfigured: sb.configured,
    backendCronEnabled: true,
    backendCronSchedule: '*/15 * * * *',
    tokenStoragePolicy: 'server-only-env-and-runtime-memory',
    platforms: ['maqam', 'rentalgate'],
  });
}

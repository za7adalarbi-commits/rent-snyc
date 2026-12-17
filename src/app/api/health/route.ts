import { NextResponse } from 'next/server';
import { getSupabaseConfig } from '@/lib/supabase';
import { getEncryptionVaultStatus } from '@/lib/cryptoVault';

export async function GET() {
  const sb = getSupabaseConfig();
  return NextResponse.json({
    ok: true,
    service: 'Al Maqam ↔ Rental Gate Inventory Integration',
    version: '4.0.0',
    storageMode: sb.configured ? 'supabase' : 'local',
    supabaseConfigured: sb.configured,
    backendCronEnabled: true,
    backendCronSchedule: '*/15 * * * *',
    tokenStoragePolicy: 'aes-256-gcm-server-vault',
    encryptionVault: getEncryptionVaultStatus(),
    platforms: ['maqam', 'rentalgate'],
  });
}

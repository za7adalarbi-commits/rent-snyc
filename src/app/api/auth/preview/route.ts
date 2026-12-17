import { NextResponse } from 'next/server';
import { createSandboxPreviewSession } from '@/lib/serverStore';

/**
 * Creates a strictly isolated, server-signed Sandbox Preview session.
 * Never reads or writes any real Supabase user rows or credentials.
 */
export async function POST() {
  const session = createSandboxPreviewSession();
  return NextResponse.json({
    ok: true,
    ...session,
    mode: 'sandbox_preview',
  });
}

import { NextResponse } from 'next/server';
import { authenticateBearerRequest } from '@/lib/serverStore';
import { getDeploymentCenterStatus } from '@/lib/deploymentService';

/**
 * Phase 14: GitHub–Vercel Automatic Deployment Center API.
 * Strictly read-only status from server-side Vercel/GitHub env & APIs (zero secrets exposed).
 */
export async function GET(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }

  const status = await getDeploymentCenterStatus();
  return NextResponse.json({ ok: true, deployment: status });
}

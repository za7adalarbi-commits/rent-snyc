import { NextResponse } from 'next/server';
import {
  authenticateBearerRequest,
  createPairedDevice,
  getWorkspaceForUser,
} from '@/lib/serverStore';

export async function GET(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'غير مصرح.' }, { status: 401 });
  }
  const ws = await getWorkspaceForUser(auth.user, auth.accessToken);
  return NextResponse.json({ ok: true, devices: ws.devices });
}

export async function POST(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول لربط جهاز جديد.' }, { status: 401 });
  }
  try {
    const body = (await req.json()) as { deviceName?: string };
    const created = await createPairedDevice(
      auth.user,
      auth.accessToken,
      String(body.deviceName || '')
    );
    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'تعذر إنشاء مفتاح الجهاز.';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

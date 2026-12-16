import { NextResponse } from 'next/server';
import {
  authenticateBearerRequest,
  authenticateDeviceKey,
  getWorkspaceForUser,
  recordDeviceHeartbeat,
  updateMappingsAndSettings,
} from '@/lib/serverStore';

export async function GET(req: Request) {
  const deviceKey = req.headers.get('x-device-key');
  if (deviceKey) {
    const devAuth = await authenticateDeviceKey(deviceKey);
    if (!devAuth) {
      return NextResponse.json({ ok: false, error: 'مفتاح الجهاز غير صالح أو ملغى.' }, { status: 401 });
    }
    const data = await recordDeviceHeartbeat(devAuth, {});
    return NextResponse.json({ ok: true, ...data });
  }

  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'غير مصرح.' }, { status: 401 });
  }
  const ws = await getWorkspaceForUser(auth.user, auth.accessToken);
  return NextResponse.json({
    ok: true,
    branchMappings: ws.branchMappings,
    carMappings: ws.carMappings,
    synonyms: ws.synonyms,
    settings: ws.settings,
  });
}

export async function PUT(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول لحفظ المطابقات.' }, { status: 401 });
  }
  try {
    const body = await req.json();
    await updateMappingsAndSettings(auth.user, auth.accessToken, body);
    const workspace = await getWorkspaceForUser(auth.user, auth.accessToken);
    return NextResponse.json({ ok: true, workspace });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'تعذر حفظ التغييرات.';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

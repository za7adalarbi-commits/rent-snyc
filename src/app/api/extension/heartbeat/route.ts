import { NextResponse } from 'next/server';
import { authenticateDeviceKey, recordDeviceHeartbeat } from '@/lib/serverStore';

export async function POST(req: Request) {
  const devAuth = await authenticateDeviceKey(req.headers.get('x-device-key'));
  if (!devAuth) {
    return NextResponse.json({ ok: false, error: 'مفتاح ربط الجهاز غير صالح أو تم إلغاؤه.' }, { status: 401 });
  }
  try {
    const body = await req.json();
    const syncBundle = await recordDeviceHeartbeat(devAuth, body);
    return NextResponse.json({
      ok: true,
      deviceId: devAuth.deviceId,
      deviceName: devAuth.deviceName,
      ...syncBundle,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'تعذر تحديث حالة الجهاز.';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

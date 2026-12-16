import { NextResponse } from 'next/server';
import {
  authenticateBearerRequest,
  authenticateDeviceKey,
  getWorkspaceForUser,
  recordSyncReport,
} from '@/lib/serverStore';
import type { InventoryRecord, SyncRunSummary } from '@/core/types';

export async function GET(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول لعرض التقارير.' }, { status: 401 });
  }
  const ws = await getWorkspaceForUser(auth.user, auth.accessToken);
  return NextResponse.json({ ok: true, syncHistory: ws.syncHistory });
}

export async function POST(req: Request) {
  const deviceKey = req.headers.get('x-device-key');
  const bearer = req.headers.get('authorization');

  try {
    const body = (await req.json()) as {
      summary?: SyncRunSummary;
      updatedRgInventory?: InventoryRecord[];
    };
    if (!body.summary || !Array.isArray(body.summary.rows)) {
      return NextResponse.json({ ok: false, error: 'بيانات تقرير المزامنة غير مكتملة.' }, { status: 400 });
    }

    if (deviceKey) {
      const devAuth = await authenticateDeviceKey(deviceKey);
      if (!devAuth) {
        return NextResponse.json({ ok: false, error: 'مفتاح ربط الجهاز غير صالح.' }, { status: 401 });
      }
      await recordSyncReport(
        devAuth.userId,
        null,
        { deviceId: devAuth.deviceId, deviceName: devAuth.deviceName },
        body.summary,
        body.updatedRgInventory
      );
      return NextResponse.json({ ok: true }, { status: 201 });
    }

    const auth = await authenticateBearerRequest(bearer);
    if (!auth) {
      return NextResponse.json({ ok: false, error: 'غير مصرح.' }, { status: 401 });
    }
    await recordSyncReport(
      auth.user.id,
      auth.accessToken,
      { deviceName: 'معاينة لوحة التحكم' },
      body.summary,
      body.updatedRgInventory
    );
    const workspace = await getWorkspaceForUser(auth.user, auth.accessToken);
    return NextResponse.json({ ok: true, workspace }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'تعذر حفظ تقرير المزامنة.';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

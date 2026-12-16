import { NextResponse } from 'next/server';
import { authenticateBearerRequest, revokePairedDevice } from '@/lib/serverStore';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'غير مصرح.' }, { status: 401 });
  }
  try {
    const { id } = await context.params;
    await revokePairedDevice(auth.user, auth.accessToken, id);
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'تعذر إلغاء ربط الجهاز.';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

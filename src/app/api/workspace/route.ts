import { NextResponse } from 'next/server';
import { authenticateBearerRequest, getWorkspaceForUser } from '@/lib/serverStore';

export async function GET(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }
  try {
    const workspace = await getWorkspaceForUser(auth.user, auth.accessToken);
    return NextResponse.json({ ok: true, workspace });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذر تحميل بيانات لوحة التحكم.' }, { status: 500 });
  }
}

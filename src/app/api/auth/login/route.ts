import { NextResponse } from 'next/server';
import { loginUser } from '@/lib/serverStore';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const result = await loginUser(String(body.email || ''), String(body.password || ''));
    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'بيانات الدخول غير صحيحة.';
    return NextResponse.json({ ok: false, error: message }, { status: 401 });
  }
}

import { NextResponse } from 'next/server';
import { registerUser } from '@/lib/serverStore';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: string; password?: string; displayName?: string };
    const result = await registerUser(
      String(body.email || ''),
      String(body.password || ''),
      String(body.displayName || '')
    );
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'تعذر إنشاء الحساب.';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

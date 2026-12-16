import { NextResponse } from 'next/server';
import { listExtensionFiles } from '@/lib/extensionFiles';

export async function GET() {
  try {
    const files = listExtensionFiles();
    return NextResponse.json({ ok: true, count: files.length, files });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذر قراءة ملفات إضافة Chrome.' }, { status: 500 });
  }
}

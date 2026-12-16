import { NextResponse } from 'next/server';
import { buildExtensionZipBuffer } from '@/lib/extensionFiles';

export async function GET() {
  try {
    const zipBytes = buildExtensionZipBuffer();
    const body = new ArrayBuffer(zipBytes.byteLength);
    new Uint8Array(body).set(zipBytes);
    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="maqam-rentalgate-sync-extension.zip"',
        'Content-Length': String(zipBytes.byteLength),
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذر إنشاء حزمة ZIP لإضافة Chrome.' }, { status: 500 });
  }
}

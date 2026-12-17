import { NextResponse } from 'next/server';
import {
  assertNoExternalApiTokens,
  authenticateBearerRequest,
  executeRealOrSandboxRollback,
  getWorkspaceForUser,
  updateSyncCheckpoint,
} from '@/lib/serverStore';

/**
 * Phase 7, 8 & 13: Real External Rollback (Restore old_value) & Scheduled Sync Checkpoint Control.
 */
export async function POST(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }

  let body: {
    action?: 'rollback' | 'checkpoint';
    changeId?: string;
    runId?: string;
    paused?: boolean;
    autoSyncEnabled?: boolean;
    intervalMinutes?: number;
  };

  try {
    body = await req.json();
    assertNoExternalApiTokens(body);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'بيانات الطلب غير صالحة.';
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }

  if (body.action === 'rollback') {
    const result = await executeRealOrSandboxRollback(auth.user.id, {
      changeId: body.changeId,
      runId: body.runId,
    });
    const workspace = await getWorkspaceForUser(auth.user, auth.accessToken);
    return NextResponse.json(
      {
        ok: result.ok,
        restoredCount: result.restoredCount,
        externalRestoredCount: result.externalRestoredCount,
        externalVerifiedCount: result.externalVerifiedCount,
        message: result.message,
        workspace,
      },
      { status: result.ok ? 200 : 400 }
    );
  }

  if (body.action === 'checkpoint') {
    const interval =
      typeof body.intervalMinutes === 'number'
        ? Math.max(5, Math.min(1440, Math.round(body.intervalMinutes)))
        : undefined;

    const checkpoint = updateSyncCheckpoint(auth.user.id, {
      ...(body.paused !== undefined ? { paused: Boolean(body.paused) } : {}),
      ...(body.autoSyncEnabled !== undefined
        ? { autoSyncEnabled: Boolean(body.autoSyncEnabled) }
        : {}),
      ...(interval !== undefined ? { intervalMinutes: interval } : {}),
    });
    const workspace = await getWorkspaceForUser(auth.user, auth.accessToken);
    return NextResponse.json({ ok: true, checkpoint, workspace });
  }

  return NextResponse.json(
    { ok: false, error: 'إجراء غير مدعوم. استخدم rollback أو checkpoint.' },
    { status: 400 }
  );
}

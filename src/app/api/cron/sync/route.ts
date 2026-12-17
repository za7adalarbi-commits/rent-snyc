import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  acquireWorkspaceSyncLock,
  applyPlatformPullResult,
  authenticateBearerRequest,
  getWorkspaceForUser,
  listLocalWorkspaceUserIds,
  persistPullResultToSupabase,
  releaseWorkspaceSyncLock,
  updateSyncCheckpoint,
} from '@/lib/serverStore';
import {
  recordPlatformAuthOutcome,
  resolveEffectivePlatformAuth,
} from '@/lib/authManager';
import { pullPlatformCatalogReadOnly } from '@/lib/platformPullers';
import { PLATFORM_PROFILES } from '@/core/urlBuilder';
import { computeDryRunPlan, filterIncrementalInventory } from '@/core/syncEngine';

function isAuthorizedCronRequest(req: Request): boolean {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  if (!cronSecret) return false;
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(provided);
  const b = Buffer.from(cronSecret);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Phase 7: Backend Scheduled Sync Job (Vercel Cron every 15 minutes — runs even when browser is closed).
 *
 * Strict Safety Guarantees:
 * - Authenticated via CRON_SECRET Bearer header (for Vercel Cron) OR logged-in user Bearer token (manual run).
 * - Enforces single-flight lock to prevent concurrent execution on the same workspace.
 * - Respects `paused` toggle and incremental `updatedAt` checkpointing.
 * - Strictly Read-Only live pulls + Dry-Run preview evaluation; NEVER writes to external Rental Gate API
 *   without explicit user approval & single authorized car test!
 */
async function handleCronSync(req: Request, trigger: 'cron' | 'manual') {
  const cronOk = isAuthorizedCronRequest(req);
  const userAuth = cronOk ? null : await authenticateBearerRequest(req.headers.get('authorization'));

  if (!cronOk && !userAuth) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'غير مصرح: يتطلب هذا المسار ترويسة Authorization: Bearer <CRON_SECRET> من Vercel Cron أو جلسة مستخدم مسجل.',
      },
      { status: 401 }
    );
  }

  const startedAt = new Date().toISOString();
  const jobId = `job-${crypto.randomUUID()}`;
  const lockOwner = `${trigger}-${jobId}`;

  // Determine target scope(s)
  const targetUserId = userAuth ? userAuth.user.id : listLocalWorkspaceUserIds()[0] || '__global__';

  if (userAuth) {
    const ws = await getWorkspaceForUser(userAuth.user, userAuth.accessToken);
    if (trigger === 'cron' && (ws.syncCheckpoint.paused || !ws.syncCheckpoint.autoSyncEnabled)) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: 'المزامنة المجدولة متوقفة مؤقتاً (Paused).',
        checkedAt: startedAt,
      });
    }

    if (!acquireWorkspaceSyncLock(targetUserId, lockOwner)) {
      return NextResponse.json(
        {
          ok: false,
          locked: true,
          error: 'توجد عملية مزامنة قيد التنفيذ حالياً على نفس الحساب — تم منع التداخل (Single-Flight Lock).',
        },
        { status: 409 }
      );
    }

    try {
      const maqamAuth = resolveEffectivePlatformAuth(targetUserId, 'maqam').auth;
      const rgAuth = resolveEffectivePlatformAuth(targetUserId, 'rentalgate').auth;

      const [maqamPull, rgPull] = await Promise.all([
        pullPlatformCatalogReadOnly({
          service: 'maqam',
          baseUrl: ws.settings.maqamBaseUrl || PLATFORM_PROFILES.maqam.defaultBaseUrl,
          carsPath: ws.settings.maqamEndpointPath || PLATFORM_PROFILES.maqam.defaultReadPath,
          branchesPath: ws.settings.maqamBranchesPath || null,
          pageSize: 50,
          maxPages: 25,
          timeoutMs: 9000,
          maxRetries: 2,
          auth: maqamAuth,
        }),
        pullPlatformCatalogReadOnly({
          service: 'rentalgate',
          baseUrl: ws.settings.rgBaseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl,
          carsPath: ws.settings.rgReadPath || PLATFORM_PROFILES.rentalgate.defaultReadPath,
          branchesPath: ws.settings.rgBranchesPath || null,
          pageSize: 20,
          maxPages: 25,
          timeoutMs: 9000,
          maxRetries: 2,
          auth: rgAuth,
        }),
      ]);

      recordPlatformAuthOutcome(targetUserId, 'maqam', {
        ok: maqamPull.ok,
        httpStatus: maqamPull.httpStatus,
        errorCategory: maqamPull.errorCategory,
        errorMessage: maqamPull.errorMessage,
      });
      recordPlatformAuthOutcome(targetUserId, 'rentalgate', {
        ok: rgPull.ok,
        httpStatus: rgPull.httpStatus,
        errorCategory: rgPull.errorCategory,
        errorMessage: rgPull.errorMessage,
      });

      applyPlatformPullResult(targetUserId, maqamPull);
      applyPlatformPullResult(targetUserId, rgPull);
      await Promise.all([
        persistPullResultToSupabase(targetUserId, userAuth.accessToken, maqamPull),
        persistPullResultToSupabase(targetUserId, userAuth.accessToken, rgPull),
      ]);

      const latestWs = await getWorkspaceForUser(userAuth.user, userAuth.accessToken);
      const incremental = filterIncrementalInventory(
        latestWs.maqamInventory,
        latestWs.syncCheckpoint.incrementalSince
      );

      const previewPlan = computeDryRunPlan({
        maqamInventory: incremental.records,
        rgInventory: latestWs.rgInventory,
        branchMappings: latestWs.branchMappings,
        carMappings: latestWs.carMappings,
        rgWriteConfigured: Boolean(
          latestWs.settings.rgDocsConfirmed && latestWs.settings.rgUpdatePath.trim()
        ),
      });

      const finishedAt = new Date().toISOString();
      const bothLiveOk = maqamPull.ok && rgPull.ok;

      const checkpoint = updateSyncCheckpoint(targetUserId, {
        lastRunAt: finishedAt,
        lastTrigger: trigger,
        lastCheckpointCursor: `pages:mq=${maqamPull.pagesFetched},rg=${rgPull.pagesFetched}`,
        ...(bothLiveOk
          ? { lastSuccessfulSyncAt: finishedAt, incrementalSince: finishedAt, lastError: null }
          : {
              lastError:
                maqamPull.errorMessage || rgPull.errorMessage || 'تعذر الاتصال الحي بإحدى المنصتين',
            }),
      });

      const finalWorkspace = await getWorkspaceForUser(userAuth.user, userAuth.accessToken);

      return NextResponse.json({
        ok: bothLiveOk,
        jobId,
        trigger,
        externalInventoryModified: false,
        syncMode: incremental.mode,
        maqamPull: {
          ok: maqamPull.ok,
          httpStatus: maqamPull.httpStatus,
          pagesFetched: maqamPull.pagesFetched,
          branches: maqamPull.branches.length,
          cars: maqamPull.cars.length,
          error: maqamPull.errorMessage,
        },
        rgPull: {
          ok: rgPull.ok,
          httpStatus: rgPull.httpStatus,
          pagesFetched: rgPull.pagesFetched,
          branches: rgPull.branches.length,
          cars: rgPull.cars.length,
          error: rgPull.errorMessage,
        },
        previewChangesCount: previewPlan.filter((p) => p.willUpdate).length,
        checkpoint,
        workspace: finalWorkspace,
        note: 'تم فحص المنصتين وإعداد معاينة الفروقات بأمان دون إجراء أي تعديل فعلي على مخزون Rental Gate الخارجي بدون اعتماد يدوي.',
      });
    } finally {
      releaseWorkspaceSyncLock(targetUserId);
    }
  }

  // Headless Vercel Cron invocation (CRON_SECRET authenticated, no browser required)
  const maqamAuth = resolveEffectivePlatformAuth(targetUserId, 'maqam').auth;
  const rgAuth = resolveEffectivePlatformAuth(targetUserId, 'rentalgate').auth;

  const [maqamPull, rgPull] = await Promise.all([
    pullPlatformCatalogReadOnly({
      service: 'maqam',
      baseUrl: PLATFORM_PROFILES.maqam.defaultBaseUrl,
      carsPath: PLATFORM_PROFILES.maqam.defaultReadPath,
      pageSize: 50,
      maxPages: 25,
      timeoutMs: 9000,
      maxRetries: 2,
      auth: maqamAuth,
    }),
    pullPlatformCatalogReadOnly({
      service: 'rentalgate',
      baseUrl: PLATFORM_PROFILES.rentalgate.defaultBaseUrl,
      carsPath: PLATFORM_PROFILES.rentalgate.defaultReadPath,
      pageSize: 20,
      maxPages: 25,
      timeoutMs: 9000,
      maxRetries: 2,
      auth: rgAuth,
    }),
  ]);

  return NextResponse.json({
    ok: maqamPull.ok && rgPull.ok,
    trigger: 'cron',
    schedule: '*/15 * * * *',
    externalInventoryModified: false,
    checkedAt: startedAt,
    maqam: {
      ok: maqamPull.ok,
      httpStatus: maqamPull.httpStatus,
      pagesFetched: maqamPull.pagesFetched,
      cars: maqamPull.cars.length,
      error: maqamPull.errorMessage,
    },
    rentalgate: {
      ok: rgPull.ok,
      httpStatus: rgPull.httpStatus,
      pagesFetched: rgPull.pagesFetched,
      cars: rgPull.cars.length,
      error: rgPull.errorMessage,
    },
  });
}

export async function GET(req: Request) {
  return handleCronSync(req, 'cron');
}

export async function POST(req: Request) {
  return handleCronSync(req, 'manual');
}

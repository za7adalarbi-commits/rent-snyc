import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  applyPlatformPullResult,
  authenticateBearerRequest,
  autoMatchWorkspaceCatalog,
  getWorkspaceForUser,
  persistPullResultToSupabase,
  recordDiscoveryWorkflowRun,
  updateMappingsAndSettings,
} from '@/lib/serverStore';
import {
  persistEncryptedCredentialsToSupabase,
  recordPlatformAuthOutcome,
  resolveEffectivePlatformAuth,
  setRuntimePlatformCredentials,
} from '@/lib/authManager';
import { discoverPlatformEndpoints } from '@/core/apiDiscovery';
import { pullPlatformCatalogReadOnly } from '@/lib/platformPullers';
import { PLATFORM_PROFILES } from '@/core/urlBuilder';
import { computeDryRunPlan } from '@/core/syncEngine';
import { checkRateLimit } from '@/lib/rateLimit';
import type { DiscoveryWorkflowRun, DiscoveryWorkflowStep, PlatformId } from '@/core/types';

function makeInitialSteps(): DiscoveryWorkflowStep[] {
  return [
    { stepNumber: 1, key: 'credentials', titleAr: 'حفظ بيانات الاتصال والمصادقة المشفرة', titleEn: 'Save Encrypted Credentials', status: 'pending', detail: '', completedAt: null },
    { stepNumber: 2, key: 'connection', titleAr: 'اختبار الاتصال المباشر بالمنصة', titleEn: 'Test Platform Connection', status: 'pending', detail: '', completedAt: null },
    { stepNumber: 3, key: 'discover_api', titleAr: 'اكتشاف مسارات API المتاحة تلقائياً', titleEn: 'Discover API Endpoints', status: 'pending', detail: '', completedAt: null },
    { stepNumber: 4, key: 'discover_branches', titleAr: 'اكتشاف مسار الفروع', titleEn: 'Discover Branches', status: 'pending', detail: '', completedAt: null },
    { stepNumber: 5, key: 'pull_branches', titleAr: 'سحب جميع صفحات الفروع تلقائياً', titleEn: 'Pull All Branch Pages', status: 'pending', detail: '', completedAt: null },
    { stepNumber: 6, key: 'discover_cars', titleAr: 'اكتشاف مسار السيارات والتفاصيل', titleEn: 'Discover Cars & Specs', status: 'pending', detail: '', completedAt: null },
    { stepNumber: 7, key: 'pull_cars', titleAr: 'سحب جميع صفحات السيارات وتفاصيلها', titleEn: 'Pull All Car Pages', status: 'pending', detail: '', completedAt: null },
    { stepNumber: 8, key: 'persist_db', titleAr: 'حفظ البيانات في Supabase بدون تكرار (Upsert)', titleEn: 'Upsert to Supabase', status: 'pending', detail: '', completedAt: null },
    { stepNumber: 9, key: 'auto_match', titleAr: 'تشغيل المطابقة الذكية للفروع والسيارات', titleEn: 'Smart Auto-Matching', status: 'pending', detail: '', completedAt: null },
    { stepNumber: 10, key: 'compare', titleAr: 'مقارنة المخزون وعرض الفروقات في Dashboard', titleEn: 'Compare Inventory & Update Dashboard', status: 'pending', detail: '', completedAt: null },
  ];
}

/**
 * Phase 4, 5, 6, 7 & 15: Zero-Config 10-Step Automatic Discovery & Import Pipeline.
 * Accepts optional credentials + settings, encrypts at rest, discovers read-only GET endpoints,
 * pulls ALL pages of branches and cars automatically, upserts to Supabase, runs auto-matching,
 * and computes inventory diffs — WITHOUT requiring any manual Import button!
 */
export async function POST(req: Request) {
  const auth = await authenticateBearerRequest(req.headers.get('authorization'));
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'يجب تسجيل الدخول أولاً.' }, { status: 401 });
  }

  const rl = checkRateLimit(`discover:${auth.user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `تم تجاوز حد الطلبات مؤقتاً. أعد المحاولة بعد ${rl.retryAfterSeconds} ثانية.` },
      { status: 429 }
    );
  }

  let body: {
    service?: PlatformId;
    baseUrl?: string;
    readPath?: string;
    branchesPath?: string;
    openApiPath?: string;
    pageSize?: number;
    authScheme?: string;
    token?: string | null;
    cookie?: string | null;
    customHeaderName?: string | null;
    rgUpdatePath?: string;
    rgUpdateMethod?: 'PATCH' | 'PUT' | 'POST';
    rgUpdatePayloadTemplate?: string;
    rgDocsConfirmed?: boolean;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'بيانات الطلب غير صالحة.' }, { status: 400 });
  }

  const service = body.service;
  if (service !== 'maqam' && service !== 'rentalgate') {
    return NextResponse.json(
      { ok: false, error: 'يجب تحديد المنصة: maqam أو rentalgate.' },
      { status: 400 }
    );
  }

  const startedAt = new Date().toISOString();
  const runId = `discrun-${crypto.randomUUID()}`;
  const steps = makeInitialSteps();
  const setStep = (
    idx: number,
    status: DiscoveryWorkflowStep['status'],
    detail: string
  ) => {
    steps[idx] = {
      ...steps[idx],
      status,
      detail,
      completedAt: new Date().toISOString(),
    };
  };

  try {
    // Step 1: Save settings & encrypt credentials at rest (AES-256-GCM) if provided
    const settingsPatch: Record<string, unknown> = {};
    if (service === 'maqam') {
      if (body.baseUrl !== undefined) settingsPatch.maqamBaseUrl = body.baseUrl;
      if (body.readPath !== undefined) settingsPatch.maqamEndpointPath = body.readPath;
      if (body.branchesPath !== undefined) settingsPatch.maqamBranchesPath = body.branchesPath;
      if (body.openApiPath !== undefined) settingsPatch.maqamOpenApiPath = body.openApiPath;
      if (typeof body.pageSize === 'number') settingsPatch.maqamPageSize = Math.max(10, Math.min(200, body.pageSize));
    } else {
      if (body.baseUrl !== undefined) settingsPatch.rgBaseUrl = body.baseUrl;
      if (body.readPath !== undefined) settingsPatch.rgReadPath = body.readPath;
      if (body.branchesPath !== undefined) settingsPatch.rgBranchesPath = body.branchesPath;
      if (body.openApiPath !== undefined) settingsPatch.rgOpenApiPath = body.openApiPath;
      if (typeof body.pageSize === 'number') settingsPatch.rgPageSize = Math.max(10, Math.min(200, body.pageSize));
      if (body.rgUpdatePath !== undefined) settingsPatch.rgUpdatePath = body.rgUpdatePath;
      if (body.rgUpdateMethod !== undefined) settingsPatch.rgUpdateMethod = body.rgUpdateMethod;
      if (body.rgUpdatePayloadTemplate !== undefined) {
        settingsPatch.rgUpdatePayloadTemplate = body.rgUpdatePayloadTemplate;
      }
      if (body.rgDocsConfirmed !== undefined) settingsPatch.rgDocsConfirmed = Boolean(body.rgDocsConfirmed);
    }

    if (Object.keys(settingsPatch).length > 0) {
      await updateMappingsAndSettings(auth.user, auth.accessToken, { settings: settingsPatch });
    }

    if (
      body.authScheme !== undefined ||
      body.token !== undefined ||
      body.cookie !== undefined ||
      body.customHeaderName !== undefined
    ) {
      setRuntimePlatformCredentials(auth.user.id, service, {
        authScheme: body.authScheme || 'unverified',
        token: body.token,
        cookie: body.cookie,
        customHeaderName: body.customHeaderName,
      });
      await persistEncryptedCredentialsToSupabase(auth.user.id, auth.accessToken, service, false);
      setStep(0, 'completed', 'تم حفظ بيانات الاتصال والمصادقة مشفرة بتشفير AES-256-GCM على الخادم فقط.');
    } else {
      setStep(0, 'completed', 'استخدام بيانات المصادقة المشفرة المحفوظة مسبقاً على الخادم.');
    }

    const wsBefore = await getWorkspaceForUser(auth.user, auth.accessToken);
    const effectiveAuth = resolveEffectivePlatformAuth(auth.user.id, service).auth;
    const baseUrl =
      service === 'maqam'
        ? wsBefore.settings.maqamBaseUrl || PLATFORM_PROFILES.maqam.defaultBaseUrl
        : wsBefore.settings.rgBaseUrl || PLATFORM_PROFILES.rentalgate.defaultBaseUrl;
    const readPath =
      service === 'maqam'
        ? wsBefore.settings.maqamEndpointPath || PLATFORM_PROFILES.maqam.defaultReadPath
        : wsBefore.settings.rgReadPath || PLATFORM_PROFILES.rentalgate.defaultReadPath;
    const branchesPath =
      service === 'maqam' ? wsBefore.settings.maqamBranchesPath : wsBefore.settings.rgBranchesPath;
    const openApiPath =
      service === 'maqam' ? wsBefore.settings.maqamOpenApiPath : wsBefore.settings.rgOpenApiPath;
    const pageSize =
      service === 'maqam'
        ? wsBefore.settings.maqamPageSize || 50
        : wsBefore.settings.rgPageSize || 20;

    // Steps 2 & 3: Test connection & Discover API endpoints (Read-Only GET ONLY)
    const discovery = await discoverPlatformEndpoints({
      service,
      baseUrl,
      customReadPath: readPath,
      customBranchesPath: branchesPath,
      openApiUrlOrPath: openApiPath,
      auth: effectiveAuth,
      timeoutMs: 7000,
    });

    const verifiedEp = discovery.endpoints.find((e) => e.status === 'verified');
    const primaryEp = verifiedEp || discovery.endpoints[0];
    recordPlatformAuthOutcome(auth.user.id, service, {
      ok: discovery.authVerified,
      httpStatus: primaryEp?.httpStatus ?? null,
      errorCategory:
        primaryEp?.status === 'auth_required'
          ? 'auth_error'
          : discovery.ok
            ? 'none'
            : 'server_error',
      errorMessage: discovery.ok ? null : primaryEp?.reason || discovery.missingRequirements[0],
    });

    if (!discovery.ok) {
      const authFailed = discovery.endpoints.some((e) => e.status === 'auth_required');
      setStep(
        1,
        'failed',
        primaryEp?.reason || `فشل الاتصال (HTTP ${primaryEp?.httpStatus ?? '—'})`
      );
      setStep(
        2,
        'failed',
        `فُحص ${discovery.endpoints.length} مسار دون نجاح قراءة حي (${authFailed ? 'المصادقة مطلوبة' : 'خطأ في المسار/الخادم'}).`
      );
      for (let i = 3; i < 10; i++) {
        setStep(i, 'skipped', 'تم الحفاظ على جميع البيانات السابقة دون حذف لحين توفير مصادقة صالحة.');
      }

      const run: DiscoveryWorkflowRun = {
        runId,
        service,
        startedAt,
        finishedAt: new Date().toISOString(),
        overallStatus: authFailed ? 'auth_required' : 'failed',
        steps,
        endpointsDiscovered: discovery.endpoints,
        branchesImported: 0,
        carsImported: 0,
        pagesRetrieved: 0,
        autoMatchedBranches: 0,
        autoMatchedCars: 0,
        preservedExistingData: true,
        missingRequirements: discovery.missingRequirements,
      };
      recordDiscoveryWorkflowRun(auth.user.id, run);
      const workspace = await getWorkspaceForUser(auth.user, auth.accessToken);
      return NextResponse.json({ ok: false, run, workspace });
    }

    setStep(
      1,
      'completed',
      `نجح الاتصال وقراءة المسار ${verifiedEp?.path || readPath} (HTTP ${verifiedEp?.httpStatus ?? 200}).`
    );
    setStep(
      2,
      'completed',
      `تم التحقق من ${discovery.endpoints.filter((e) => e.status === 'verified').length} مسار قراءة صالح.`
    );

    const effectiveCarsPath = discovery.bestCarsPath || readPath;
    const effectiveBranchesPath = discovery.bestBranchesPath || branchesPath || null;

    setStep(
      3,
      effectiveBranchesPath ? 'completed' : 'warning',
      effectiveBranchesPath
        ? `تم اكتشاف مسار الفروع المستقل: GET ${effectiveBranchesPath}`
        : 'سيتم استخراج الفروع تلقائياً من استجابة السيارات مع جميع بياناتها المتاحة.'
    );
    setStep(5, 'completed', `تم اعتماد مسار السيارات: GET ${effectiveCarsPath}`);

    // Steps 5 & 7: Automatic Paginated Pull of ALL Branches & Cars
    const hasConfiguredAuth = Boolean(effectiveAuth.token || effectiveAuth.cookie);
    const pullResult = await pullPlatformCatalogReadOnly({
      service,
      baseUrl,
      carsPath: effectiveCarsPath,
      branchesPath: effectiveBranchesPath,
      pageSize,
      maxPages: hasConfiguredAuth ? 50 : 5,
      timeoutMs: 10000,
      maxRetries: 2,
      auth: effectiveAuth,
    });

    if (!pullResult.ok) {
      applyPlatformPullResult(auth.user.id, pullResult);
      setStep(4, 'failed', pullResult.errorMessage || 'تعذر سحب الفروع.');
      setStep(6, 'failed', pullResult.errorMessage || 'تعذر سحب السيارات.');
      for (let i = 7; i < 10; i++) {
        setStep(i, 'skipped', 'تم الإبقاء على البيانات السابقة سليمة دون حذف.');
      }
      const run: DiscoveryWorkflowRun = {
        runId,
        service,
        startedAt,
        finishedAt: new Date().toISOString(),
        overallStatus: 'partial',
        steps,
        endpointsDiscovered: discovery.endpoints,
        branchesImported: 0,
        carsImported: 0,
        pagesRetrieved: pullResult.pagesFetched,
        autoMatchedBranches: 0,
        autoMatchedCars: 0,
        preservedExistingData: true,
        missingRequirements: [pullResult.errorMessage || 'فشل السحب المتعدد الصفحات'],
      };
      recordDiscoveryWorkflowRun(auth.user.id, run);
      const workspace = await getWorkspaceForUser(auth.user, auth.accessToken);
      return NextResponse.json({ ok: false, run, workspace });
    }

    setStep(
      4,
      'completed',
      `تم سحب ${pullResult.branches.length} فرع تلقائياً (${pullResult.branchesSource === 'dedicated_endpoint' ? 'مسار فروع مستقل' : 'مستخرج من بيانات السيارات'}).`
    );
    setStep(
      6,
      'completed',
      `تم سحب ${pullResult.cars.length} سيارة وتفاصيلها عبر ${pullResult.pagesFetched} صفحة.`
    );

    // Step 8: Apply & Upsert to Supabase (Zero Duplication + Backup Snapshot)
    applyPlatformPullResult(auth.user.id, pullResult);
    const sbRes = await persistPullResultToSupabase(auth.user.id, auth.accessToken, pullResult);
    setStep(
      7,
      'completed',
      sbRes.persistedToSupabase
        ? 'تم الحفظ في Supabase PostgreSQL عبر Upsert بدون تكرار مع أخذ نسخة احتياطية تلقائية.'
        : 'تم الحفظ في ذاكرة الخادم الآمنة مع نسخة احتياطية تلقائية (بانتظار ربط Supabase ENV للحفظ الدائم).'
    );

    // Step 9: Smart Automatic Branch & Car Matching
    const matchStats = autoMatchWorkspaceCatalog(auth.user.id);
    setStep(
      8,
      'completed',
      `المطابقة الذكية التلقائية: ${matchStats.autoMatchedBranches} فرع مؤكد جديد، ${matchStats.autoMatchedCars} سيارة مؤكدة جديدة.`
    );

    // Step 10: Compare Inventory & Display Differences
    const finalWorkspace = await getWorkspaceForUser(auth.user, auth.accessToken);
    const previewPlan = computeDryRunPlan({
      maqamInventory: finalWorkspace.maqamInventory,
      rgInventory: finalWorkspace.rgInventory,
      branchMappings: finalWorkspace.branchMappings,
      carMappings: finalWorkspace.carMappings,
      rgWriteConfigured: Boolean(
        finalWorkspace.settings.rgDocsConfirmed && finalWorkspace.settings.rgUpdatePath.trim()
      ),
    });
    const diffCount = previewPlan.filter((p) => p.diff !== null && p.diff !== 0).length;
    setStep(
      9,
      'completed',
      `تمت مقارنة المخزون وتحديث Dashboard — عدد الفروقات المرصودة: ${diffCount} (بدون أي تعديل تلقائي على المنصة الخارجية).`
    );

    const run: DiscoveryWorkflowRun = {
      runId,
      service,
      startedAt,
      finishedAt: new Date().toISOString(),
      overallStatus: 'completed',
      steps,
      endpointsDiscovered: discovery.endpoints,
      branchesImported: pullResult.branches.length,
      carsImported: pullResult.cars.length,
      pagesRetrieved: pullResult.pagesFetched,
      autoMatchedBranches: matchStats.autoMatchedBranches,
      autoMatchedCars: matchStats.autoMatchedCars,
      preservedExistingData: false,
      missingRequirements: discovery.missingRequirements,
    };

    recordDiscoveryWorkflowRun(auth.user.id, run);
    const updatedWs = await getWorkspaceForUser(auth.user, auth.accessToken);

    return NextResponse.json({
      ok: true,
      run,
      workspace: updatedWs,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'حدث خطأ أثناء دورة الاكتشاف التلقائي.';
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
}

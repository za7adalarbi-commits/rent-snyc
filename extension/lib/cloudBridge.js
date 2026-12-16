// Maqam – Rental Gate Inventory Sync | Vercel Cloud Dashboard Bridge
// SECURITY GUARANTEE: Maqam and Rental Gate API tokens and cookies are NEVER read, packaged, or transmitted
// to Vercel or Supabase. Only connection health status, confirmed mappings, and sanitized reports cross HTTPS.

import { classifyHttpStatusError, sanitizeDiagnosticText } from './urlBuilder.js';

function buildCloudEndpointUrl(rawDashboardUrl, apiPath) {
  const raw = String(rawDashboardUrl || '').trim();
  if (!raw || raw.toLowerCase() === 'undefined' || raw.toLowerCase() === 'null') {
    throw new Error('رابط لوحة تحكم Vercel فارغ أو غير صالح.');
  }
  const parsedOrigin = new URL(raw);
  const isLocalDev = parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1';
  if (parsedOrigin.protocol !== 'https:' && !isLocalDev) {
    throw new Error('يجب أن يبدأ رابط لوحة تحكم Vercel ببروتوكول https:// للأمان.');
  }
  const cleanPath = String(apiPath || '').trim();
  if (!cleanPath.startsWith('/api/')) {
    throw new Error('مسار API السحابي غير صالح.');
  }
  return new URL(cleanPath, parsedOrigin.origin).toString();
}

export async function sendHeartbeatAndPullMappings(state) {
  const cloud = state.cloudLink || {};
  if (!cloud.dashboardUrl || !cloud.deviceKey) {
    return { ok: false, skipped: true, error: 'الربط مع لوحة تحكم Vercel غير مُعد بعد.' };
  }

  const secrets = [cloud.deviceKey, state.maqamConnection?.token, state.rgConnection?.token];
  try {
    const endpoint = '/api/extension/heartbeat';
    const url = buildCloudEndpointUrl(cloud.dashboardUrl, endpoint);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Key': cloud.deviceKey.trim(),
      },
      body: JSON.stringify({
        autoSyncEnabled: Boolean(state.autoSyncEnabled),
        maqamStatus: state.maqamConnection?.status || 'unconfigured',
        rgStatus: state.rgConnection?.status || 'unconfigured',
        lastSyncAt: state.lastSyncAt || null,
        nextSyncAt: state.nextSyncAt || null,
        browserInfo: 'Google Chrome · Manifest V3',
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      const diag = classifyHttpStatusError({
        service: 'vercel',
        method: 'POST',
        endpoint,
        status: res.status,
        serverDetail: data?.error || '',
        secrets,
      });
      return { ok: false, skipped: false, error: diag.message };
    }
    return { ok: true, skipped: false, data };
  } catch (err) {
    return {
      ok: false,
      skipped: false,
      error: sanitizeDiagnosticText(err?.message || 'تعذر الاتصال بلوحة تحكم Vercel.', secrets),
    };
  }
}

export async function uploadSanitizedSyncReport(state, summary) {
  const cloud = state.cloudLink || {};
  if (!cloud.dashboardUrl || !cloud.deviceKey) {
    return { ok: false, skipped: true };
  }

  const secrets = [cloud.deviceKey, state.maqamConnection?.token, state.rgConnection?.token];
  try {
    const endpoint = '/api/sync/reports';
    const url = buildCloudEndpointUrl(cloud.dashboardUrl, endpoint);
    const cleanSummary = {
      ...summary,
      rows: (summary.rows || []).map((r) => ({
        ...r,
        failureReason: r.failureReason ? sanitizeDiagnosticText(r.failureReason, secrets) : null,
      })),
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Key': cloud.deviceKey.trim(),
      },
      body: JSON.stringify({ summary: cleanSummary }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      const diag = classifyHttpStatusError({
        service: 'vercel',
        method: 'POST',
        endpoint,
        status: res.status,
        serverDetail: data?.error || '',
        secrets,
      });
      return { ok: false, skipped: false, error: diag.message };
    }
    return { ok: true, skipped: false, error: null };
  } catch (err) {
    return {
      ok: false,
      skipped: false,
      error: sanitizeDiagnosticText(err?.message || 'تعذر رفع التقرير إلى لوحة Vercel.', secrets),
    };
  }
}

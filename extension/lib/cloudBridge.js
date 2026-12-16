// Maqam – Rental Gate Inventory Sync | Vercel Cloud Dashboard Bridge
// SECURITY GUARANTEE: Maqam and Rental Gate API tokens are NEVER read, packaged, or transmitted
// to Vercel or Supabase. Only connection health status, confirmed mappings, and sanitized reports cross HTTPS.

import { sanitizeText } from './api.js';

function assertHttpsDashboardUrl(rawUrl) {
  const parsed = new URL(String(rawUrl || '').trim());
  const isLocalDev = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !isLocalDev) {
    throw new Error('يجب أن يبدأ رابط لوحة تحكم Vercel ببروتوكول https:// للأمان.');
  }
  return parsed.origin;
}

export async function sendHeartbeatAndPullMappings(state) {
  const cloud = state.cloudLink || {};
  if (!cloud.dashboardUrl || !cloud.deviceKey) {
    return { ok: false, skipped: true, error: 'الربط مع لوحة تحكم Vercel غير مُعد بعد.' };
  }

  try {
    const origin = assertHttpsDashboardUrl(cloud.dashboardUrl);
    const res = await fetch(`${origin}/api/extension/heartbeat`, {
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

    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return { ok: false, skipped: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, skipped: false, data };
  } catch (err) {
    return { ok: false, skipped: false, error: err?.message || 'تعذر الاتصال بلوحة تحكم Vercel.' };
  }
}

export async function uploadSanitizedSyncReport(state, summary) {
  const cloud = state.cloudLink || {};
  if (!cloud.dashboardUrl || !cloud.deviceKey) {
    return { ok: false, skipped: true };
  }

  try {
    const origin = assertHttpsDashboardUrl(cloud.dashboardUrl);
    const secrets = [state.maqamConnection?.token, state.rgConnection?.token];
    const cleanSummary = {
      ...summary,
      rows: (summary.rows || []).map((r) => ({
        ...r,
        failureReason: r.failureReason ? sanitizeText(r.failureReason, secrets) : null,
      })),
    };

    const res = await fetch(`${origin}/api/sync/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Key': cloud.deviceKey.trim(),
      },
      body: JSON.stringify({ summary: cleanSummary }),
    });
    const data = await res.json();
    return { ok: Boolean(res.ok && data?.ok), skipped: false, error: data?.error || null };
  } catch (err) {
    return { ok: false, skipped: false, error: err?.message || 'تعذر رفع التقرير إلى لوحة Vercel.' };
  }
}

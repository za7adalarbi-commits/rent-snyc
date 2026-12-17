// Maqam – Rental Gate Inventory Sync | Manifest V3 Background Service Worker
// Uses chrome.alarms API for 15-minute periodic sync even when popup/dashboard is closed.

import { loadState, saveState, runFullSyncCycle, appendLog } from './lib/sync.js';
import { sendHeartbeatAndPullMappings } from './lib/cloudBridge.js';

const ALARM_NAME = 'maqam_rg_auto_sync';
const INTERVAL_MINUTES = 15;

async function ensureAlarmSchedule() {
  const state = await loadState();
  if (state.autoSyncEnabled) {
    const existing = await chrome.alarms.get(ALARM_NAME);
    if (!existing) {
      await chrome.alarms.create(ALARM_NAME, { periodInMinutes: INTERVAL_MINUTES });
    }
    const alarm = await chrome.alarms.get(ALARM_NAME);
    if (alarm) {
      state.nextSyncAt = new Date(alarm.scheduledTime).toISOString();
      await saveState(state);
    }
  } else {
    await chrome.alarms.clear(ALARM_NAME);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const state = await loadState();
  await saveState(appendLog(state, 'info', 'تم تثبيت/تحديث إضافة مزامنة المقام مع Rental Gate بنجاح.'));
  await ensureAlarmSchedule();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarmSchedule();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  const state = await loadState();
  if (!state.autoSyncEnabled || state.safeDiagnosticMode) return;
  await runFullSyncCycle({ isDryRun: false });
  const updatedAlarm = await chrome.alarms.get(ALARM_NAME);
  const freshState = await loadState();
  freshState.nextSyncAt = updatedAlarm ? new Date(updatedAlarm.scheduledTime).toISOString() : null;
  await saveState(freshState);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg?.type === 'START_AUTO_SYNC') {
      let state = await loadState();
      if (state.safeDiagnosticMode) {
        sendResponse({
          ok: false,
          error: 'المزامنة التلقائية موقوفة أثناء وضع التشخيص الآمن حتى تنجح اختبارات القراءة الفعلية وبموافقتك الصريحة.',
        });
        return;
      }
      await chrome.alarms.create(ALARM_NAME, { periodInMinutes: INTERVAL_MINUTES });
      const alarm = await chrome.alarms.get(ALARM_NAME);
      state.autoSyncEnabled = true;
      state.nextSyncAt = alarm ? new Date(alarm.scheduledTime).toISOString() : new Date(Date.now() + INTERVAL_MINUTES * 60000).toISOString();
      state = appendLog(state, 'success', 'تم تشغيل المزامنة التلقائية كل 15 دقيقة.');
      await saveState(state);
      await sendHeartbeatAndPullMappings(state);
      sendResponse({ ok: true, state });
      return;
    }

    if (msg?.type === 'STOP_AUTO_SYNC') {
      await chrome.alarms.clear(ALARM_NAME);
      let state = await loadState();
      state.autoSyncEnabled = false;
      state.nextSyncAt = null;
      state = appendLog(state, 'info', 'تم إيقاف المزامنة التلقائية.');
      await saveState(state);
      await sendHeartbeatAndPullMappings(state);
      sendResponse({ ok: true, state });
      return;
    }

    if (msg?.type === 'SYNC_NOW') {
      const result = await runFullSyncCycle({
        isDryRun: Boolean(msg.isDryRun),
        singleTargetKey: msg.singleTargetKey || null,
      });
      sendResponse(result);
      return;
    }

    if (msg?.type === 'GET_STATE') {
      const state = await loadState();
      sendResponse({ ok: true, state });
      return;
    }

    sendResponse({ ok: false, error: 'أمر غير معروف.' });
  })();
  return true; // Keep message channel open for async response
});

const STATUS_LABELS = {
  unconfigured: 'غير مُعد',
  connected: 'متصل',
  expired: 'انتهت صلاحية التوكن',
  error: 'خطأ في الاتصال',
};

function fmtTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-SA', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

async function refresh() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  if (!res?.ok) return;
  const s = res.state;
  document.getElementById('autoStatus').textContent = s.autoSyncEnabled ? 'تعمل كل 15 دقيقة' : 'متوقفة';
  document.getElementById('maqamStatus').textContent = STATUS_LABELS[s.maqamConnection?.status] || 'غير مُعد';
  document.getElementById('rgStatus').textContent = STATUS_LABELS[s.rgConnection?.status] || 'غير مُعد';
  document.getElementById('lastSync').textContent = fmtTime(s.lastSyncAt);
  document.getElementById('nextSync').textContent = s.autoSyncEnabled ? fmtTime(s.nextSyncAt) : '—';
}

function showFeedback(text, isError = false) {
  const el = document.getElementById('feedback');
  el.textContent = text;
  el.className = isError ? 'feedback feedback-error' : 'feedback feedback-ok';
}

document.getElementById('btnStart').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'START_AUTO_SYNC' });
  showFeedback(res?.ok ? 'تم تشغيل المزامنة التلقائية كل 15 دقيقة.' : (res?.error || 'تعذر التشغيل'), !res?.ok);
  await refresh();
});

document.getElementById('btnStop').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'STOP_AUTO_SYNC' });
  showFeedback(res?.ok ? 'تم إيقاف المزامنة التلقائية.' : (res?.error || 'تعذر الإيقاف'), !res?.ok);
  await refresh();
});

document.getElementById('btnSyncNow').addEventListener('click', async () => {
  showFeedback('جارٍ تنفيذ المزامنة الآن...');
  const res = await chrome.runtime.sendMessage({ type: 'SYNC_NOW', isDryRun: false });
  showFeedback(res?.ok ? `تمت المزامنة: تحديث ${res.summary.updatedCount} سيارة.` : (res?.error || 'تعذرت المزامنة'), !res?.ok);
  await refresh();
});

document.getElementById('btnOpenDashboard').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

refresh();

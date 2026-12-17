import { loadState, saveState, computeDryRun, STATUS_AR, appendLog } from './lib/sync.js';
import { maskToken, testMaqamConnection, testRentalGateConnection } from './lib/api.js';
import { buildValidatedApiUrl } from './lib/urlBuilder.js';
import { suggestBranchMatch, suggestCarMatches } from './lib/matching.js';
import { sendHeartbeatAndPullMappings } from './lib/cloudBridge.js';

let currentState = null;

function fmtDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-SA', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

function showAlert(msg, isError = false) {
  const el = document.getElementById('globalAlert');
  el.textContent = msg;
  el.className = isError ? 'alert alert-error' : 'alert alert-ok';
}

function switchTab(tabId) {
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabId}`));
  const activeBtn = document.querySelector(`.nav-btn[data-tab="${tabId}"]`);
  if (activeBtn) document.getElementById('pageTitle').textContent = activeBtn.textContent;
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

function renderAll() {
  const s = currentState;
  if (!s) return;

  const lastRun = s.syncHistory?.[0];
  const matchedBranches = (s.branchMappings || []).filter((b) => b.confirmed).length;
  const matchedCars = (s.carMappings || []).filter((c) => c.confirmed).length;
  const unmatchedBranches = Math.max(0, (s.maqamBranches || []).length - matchedBranches);
  const unmatchedCars = Math.max(0, (s.maqamCars || []).length - matchedCars);

  const kpis = [
    ['حالة المزامنة التلقائية', s.autoSyncEnabled ? 'مفعّلة (كل 15 دقيقة)' : 'متوقفة'],
    ['آخر مزامنة', fmtDate(s.lastSyncAt)],
    ['المزامنة القادمة', s.autoSyncEnabled ? fmtDate(s.nextSyncAt) : '—'],
    ['اتصال المقام', s.maqamConnection.status],
    ['اتصال Rental Gate', s.rgConnection.status],
    ['السيارات المطابقة', String(matchedCars)],
    ['الفروع المطابقة', String(matchedBranches)],
    ['تم تحديثها (آخر دورة)', String(lastRun?.updatedCount ?? 0)],
    ['لم تتغير (آخر دورة)', String(lastRun?.unchangedCount ?? 0)],
    ['سيارات غير مطابقة', String(unmatchedCars)],
    ['فروع غير مطابقة', String(unmatchedBranches)],
    ['الأخطاء (آخر دورة)', String(lastRun?.errorCount ?? 0)],
  ];

  const kpiGrid = document.getElementById('kpiGrid');
  kpiGrid.textContent = '';
  for (const [label, val] of kpis) {
    const div = document.createElement('div');
    div.className = 'kpi-box';
    const lbl = document.createElement('div');
    lbl.className = 'kpi-label';
    lbl.textContent = label;
    const num = document.createElement('div');
    num.className = 'kpi-val mono';
    num.textContent = val;
    div.append(lbl, num);
    kpiGrid.appendChild(div);
  }

  // Logs
  const logsEl = document.getElementById('logsContainer');
  logsEl.textContent = '';
  for (const log of (s.logs || []).slice(0, 20)) {
    const row = document.createElement('div');
    row.className = 'log-row';
    const time = document.createElement('span');
    time.className = 'mono muted';
    time.textContent = fmtDate(log.timestamp);
    const msg = document.createElement('span');
    msg.textContent = log.message;
    row.append(time, msg);
    logsEl.appendChild(row);
  }

  // Cloud link hydration (never expose device key in full)
  const cloud = s.cloudLink || {};
  document.getElementById('cloudDashboardUrl').value = cloud.dashboardUrl || '';
  document.getElementById('cloudLinkMeta').textContent = cloud.dashboardUrl
    ? `الحالة: ${cloud.status === 'linked' ? 'مرتبط بنجاح' : 'محفوظ بانتظار المزامنة'} · المفتاح: ${maskToken(cloud.deviceKey)} · آخر تزامن: ${fmtDate(cloud.lastSyncedAt)}`
    : 'غير مرتبط بلوحة تحكم Vercel بعد (تعمل الإضافة محلياً بالكامل حتى بدون ربط).';

  // Tokens form hydration (NEVER place raw token back into DOM text)
  document.getElementById('maqamBaseUrl').value = s.maqamConnection.baseUrl;
  document.getElementById('maqamEndpoint').value = s.maqamConnection.endpointPath;
  document.getElementById('maqamAuthScheme').value = s.maqamConnection.authScheme;
  document.getElementById('maqamMasked').textContent = `(المحفوظ: ${maskToken(s.maqamConnection.token)})`;
  document.getElementById('maqamConnMeta').textContent = `الحالة: ${s.maqamConnection.status} · آخر اتصال ناجح: ${fmtDate(s.maqamConnection.lastSuccessAt)}`;
  const maqamPreview = buildValidatedApiUrl({
    service: 'maqam',
    baseUrl: s.maqamConnection.baseUrl,
    method: 'GET',
    endpointPath: s.maqamConnection.endpointPath,
    queryParams: { page: 0, size: 50 },
  });
  document.getElementById('maqamUrlPreview').textContent = maqamPreview.ok
    ? `GET ${maqamPreview.url}`
    : `تنبيه مسار: ${maqamPreview.error}`;

  document.getElementById('rgBaseUrl').value = s.rgConnection.baseUrl;
  document.getElementById('rgAuthScheme').value = s.rgConnection.authScheme;
  document.getElementById('rgReadPath').value = s.rgEndpoints.readInventoryPath;
  document.getElementById('rgUpdatePath').value = s.rgEndpoints.updateInventoryPath;
  document.getElementById('rgUpdateMethod').value = s.rgEndpoints.updateMethod;
  document.getElementById('rgBodyTemplate').value = s.rgEndpoints.updateBodyTemplate;
  document.getElementById('rgDocsConfirmed').checked = Boolean(s.rgEndpoints.docsConfirmed);
  document.getElementById('rgMasked').textContent = `(المحفوظ: ${maskToken(s.rgConnection.token)})`;
  document.getElementById('rgConnMeta').textContent = `الحالة: ${s.rgConnection.status} · آخر اتصال ناجح: ${fmtDate(s.rgConnection.lastSuccessAt)}`;
  const rgPreview = s.rgEndpoints.readInventoryPath
    ? buildValidatedApiUrl({
        service: 'rentalgate',
        baseUrl: s.rgConnection.baseUrl,
        method: 'GET',
        endpointPath: s.rgEndpoints.readInventoryPath,
        queryParams: { page: 0, size: Number(s.rgEndpoints.readPageSize) || 20 },
      })
    : null;
  document.getElementById('rgUrlPreview').textContent = !rgPreview
    ? 'أدخل مسار قراءة المخزون الفعلي (مثل /cars/search) للتحقق من الرابط.'
    : rgPreview.ok
      ? `GET ${rgPreview.url}`
      : `تنبيه مسار: ${rgPreview.error}`;

  renderBranches();
  renderCars();
  renderDryRun();
  renderReports();
}

function renderBranches() {
  const wrap = document.getElementById('branchTableWrap');
  wrap.textContent = '';
  const mBranches = currentState.maqamBranches || [];
  if (mBranches.length === 0) {
    wrap.textContent = 'لم يتم استيراد فروع بعد. اختبر الاتصال بواجهتي API لاستيراد الفروع.';
    return;
  }
  const table = document.createElement('table');
  table.className = 'data-table';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  ['فرع المقام', 'الفرع المقابل في Rental Gate', 'الحالة', 'إجراء'].forEach((h) => {
    const th = document.createElement('th');
    th.textContent = h;
    hr.appendChild(th);
  });
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const mb of mBranches) {
    const existing = (currentState.branchMappings || []).find((m) => m.maqamBranchId === mb.id);
    const suggestion = suggestBranchMatch(mb.name, currentState.rgBranches || []);
    const tr = document.createElement('tr');

    const td1 = document.createElement('td');
    td1.textContent = `${mb.name} (${mb.id})`;

    const td2 = document.createElement('td');
    const sel = document.createElement('select');
    const optEmpty = document.createElement('option');
    optEmpty.value = '';
    optEmpty.textContent = suggestion ? `اختر فرعاً (مقترح: ${suggestion.name})` : 'اختر فرعاً في Rental Gate';
    sel.appendChild(optEmpty);
    for (const rb of currentState.rgBranches || []) {
      const opt = document.createElement('option');
      opt.value = rb.id;
      opt.textContent = `${rb.name} (${rb.id})`;
      if (existing?.rgBranchId === rb.id) opt.selected = true;
      sel.appendChild(opt);
    }
    td2.appendChild(sel);

    const td3 = document.createElement('td');
    td3.textContent = existing?.confirmed ? 'مطابقة مؤكدة' : 'غير مطابق';

    const td4 = document.createElement('td');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'تأكيد المطابقة';
    btn.addEventListener('click', async () => {
      if (!sel.value) return showAlert('اختر فرعاً من Rental Gate أولاً.', true);
      const rgB = (currentState.rgBranches || []).find((r) => r.id === sel.value);
      const others = (currentState.branchMappings || []).filter((m) => m.maqamBranchId !== mb.id);
      currentState.branchMappings = [
        ...others,
        { maqamBranchId: mb.id, maqamBranchName: mb.name, rgBranchId: rgB.id, rgBranchName: rgB.name, confirmed: true, updatedAt: new Date().toISOString() },
      ];
      await saveState(currentState);
      showAlert(`تم تأكيد مطابقة الفرع: ${mb.name}`);
      renderAll();
    });
    td4.appendChild(btn);

    tr.append(td1, td2, td3, td4);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
}

function renderCars() {
  const wrap = document.getElementById('carTableWrap');
  wrap.textContent = '';
  const mCars = currentState.maqamCars || [];
  if (mCars.length === 0) {
    wrap.textContent = 'لم يتم استيراد قائمة السيارات بعد.';
  } else {
    const table = document.createElement('table');
    table.className = 'data-table';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    ['سيارة المقام', 'الموديل والفئة', 'سيارة Rental Gate', 'الحالة', 'إجراء'].forEach((h) => {
      const th = document.createElement('th');
      th.textContent = h;
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const mc of mCars) {
      const existing = (currentState.carMappings || []).find((m) => m.maqamCarId === mc.id);
      const suggestions = suggestCarMatches(mc, currentState.rgCars || [], currentState.synonyms || []);
      const tr = document.createElement('tr');

      const td1 = document.createElement('td');
      td1.textContent = mc.name;

      const td2 = document.createElement('td');
      td2.textContent = `${mc.modelYear || '—'} · ${mc.category || '—'}`;

      const td3 = document.createElement('td');
      const sel = document.createElement('select');
      const opt0 = document.createElement('option');
      opt0.value = '';
      opt0.textContent = suggestions[0] ? `مقترح (${suggestions[0].score}%): ${suggestions[0].rgCar.name}` : 'اختر السيارة المقابلة';
      sel.appendChild(opt0);
      for (const rc of currentState.rgCars || []) {
        const opt = document.createElement('option');
        opt.value = rc.id;
        opt.textContent = `${rc.name} (${rc.modelYear || '—'})`;
        if (existing?.rgCarId === rc.id) opt.selected = true;
        sel.appendChild(opt);
      }
      td3.appendChild(sel);

      const td4 = document.createElement('td');
      td4.textContent = existing?.confirmed ? 'مؤكدة' : 'غير مطابقة (مستبعدة)';

      const td5 = document.createElement('td');
      const btnConfirm = document.createElement('button');
      btnConfirm.type = 'button';
      btnConfirm.className = 'btn btn-primary';
      btnConfirm.textContent = 'تأكيد';
      btnConfirm.addEventListener('click', async () => {
        if (!sel.value) return showAlert('اختر السيارة من Rental Gate أولاً.', true);
        const rc = (currentState.rgCars || []).find((r) => r.id === sel.value);
        const others = (currentState.carMappings || []).filter((m) => m.maqamCarId !== mc.id);
        currentState.carMappings = [
          ...others,
          { maqamCarId: mc.id, maqamCarName: mc.name, rgCarId: rc.id, rgCarName: rc.name, confirmed: true, updatedAt: new Date().toISOString() },
        ];
        await saveState(currentState);
        showAlert(`تم تأكيد مطابقة السيارة: ${mc.name}`);
        renderAll();
      });
      td5.appendChild(btnConfirm);

      if (existing) {
        const btnCancel = document.createElement('button');
        btnCancel.type = 'button';
        btnCancel.className = 'btn btn-danger';
        btnCancel.textContent = 'إلغاء';
        btnCancel.addEventListener('click', async () => {
          currentState.carMappings = (currentState.carMappings || []).filter((m) => m.maqamCarId !== mc.id);
          await saveState(currentState);
          renderAll();
        });
        td5.appendChild(btnCancel);
      }

      tr.append(td1, td2, td3, td4, td5);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
  }

  // Synonyms list
  const synWrap = document.getElementById('synonymList');
  synWrap.textContent = '';
  for (const syn of currentState.synonyms || []) {
    const item = document.createElement('div');
    item.className = 'syn-row';
    item.textContent = `${syn.canonical}: ${(syn.aliases || []).join(' ، ')}`;
    synWrap.appendChild(item);
  }
}

function renderDryRun() {
  const wrap = document.getElementById('dryRunWrap');
  wrap.textContent = '';
  const plan = computeDryRun(currentState);
  if (plan.length === 0) {
    wrap.textContent = 'لا توجد بيانات مخزون للمعاينة بعد.';
    return;
  }
  const table = document.createElement('table');
  table.className = 'data-table';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  ['الفرع', 'السيارة (المقام / RG)', 'الحالي في RG', 'في المقام', 'بعد المزامنة', 'الفرق', 'الحالة'].forEach((h) => {
    const th = document.createElement('th');
    th.textContent = h;
    hr.appendChild(th);
  });
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const item of plan) {
    const tr = document.createElement('tr');
    [
      item.branchName,
      `${item.maqamCarName} / ${item.rgCarName}`,
      item.currentRgCount ?? '—',
      item.maqamCount,
      item.targetCount ?? '—',
      item.diff ?? '—',
      STATUS_AR[item.status] || item.status,
    ].forEach((val) => {
      const td = document.createElement('td');
      td.textContent = String(val);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
}

function renderReports() {
  const wrap = document.getElementById('reportsWrap');
  wrap.textContent = '';
  const query = (document.getElementById('reportSearch').value || '').trim().toLowerCase();
  const rows = (currentState.syncHistory || []).flatMap((h) => h.rows || []);
  const filtered = rows.filter((r) => !query || `${r.maqamCarName} ${r.rgCarName}`.toLowerCase().includes(query));
  if (filtered.length === 0) {
    wrap.textContent = 'لا توجد تقارير مزامنة مسجلة بعد.';
    return;
  }
  const table = document.createElement('table');
  table.className = 'data-table';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  ['الوقت', 'الفرع', 'المقام', 'Rental Gate', 'السابق', 'الجديد', 'الفرق', 'الحالة'].forEach((h) => {
    const th = document.createElement('th');
    th.textContent = h;
    hr.appendChild(th);
  });
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  for (const r of filtered.slice(0, 100)) {
    const tr = document.createElement('tr');
    [fmtDate(r.timestamp), r.branchName, r.maqamCarName, r.rgCarName, r.previousRgCount ?? '—', r.newMaqamCount ?? '—', r.diff ?? '—', STATUS_AR[r.status] || r.status].forEach((v) => {
      const td = document.createElement('td');
      td.textContent = String(v);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
}

// Button bindings
document.getElementById('topStartAuto').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'START_AUTO_SYNC' });
  if (res?.ok) {
    currentState = res.state;
    showAlert('تم تشغيل المزامنة التلقائية كل 15 دقيقة.');
    renderAll();
  } else {
    showAlert(res?.error || 'المزامنة التلقائية موقوفة أثناء وضع التشخيص الآمن.', true);
  }
});

document.getElementById('topStopAuto').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'STOP_AUTO_SYNC' });
  if (res?.ok) { currentState = res.state; showAlert('تم إيقاف المزامنة التلقائية.'); renderAll(); }
});

document.getElementById('topSyncNow').addEventListener('click', async () => {
  showAlert('جارٍ تنفيذ المزامنة...');
  const res = await chrome.runtime.sendMessage({ type: 'SYNC_NOW', isDryRun: false });
  currentState = await loadState();
  showAlert(res?.ok ? `تمت المزامنة بنجاح: ${res.summary.updatedCount} تحديث.` : (res?.error || 'تعذرت المزامنة'), !res?.ok);
  renderAll();
});

document.getElementById('btnSaveCloudLink').addEventListener('click', async () => {
  const url = document.getElementById('cloudDashboardUrl').value.trim();
  const key = document.getElementById('cloudDeviceKey').value.trim();
  currentState.cloudLink = {
    ...(currentState.cloudLink || {}),
    dashboardUrl: url,
    deviceKey: key || currentState.cloudLink?.deviceKey || '',
  };
  document.getElementById('cloudDeviceKey').value = '';
  const syncRes = await sendHeartbeatAndPullMappings(currentState);
  if (syncRes.ok) {
    currentState.cloudLink.status = 'linked';
    currentState.cloudLink.lastSyncedAt = new Date().toISOString();
    currentState = appendLog(currentState, 'success', 'تم ربط الإضافة بلوحة تحكم Vercel بنجاح دون إرسال أي توكنات.');
    showAlert('تم الربط مع لوحة تحكم Vercel ومزامنة المطابقات بنجاح.');
  } else {
    currentState.cloudLink.status = 'error';
    showAlert('تم حفظ الإعدادات لكن تعذر الاتصال بلوحة Vercel: ' + (syncRes.error || ''), true);
  }
  await saveState(currentState);
  renderAll();
});

document.getElementById('btnUnlinkCloud').addEventListener('click', async () => {
  currentState.cloudLink = { dashboardUrl: '', deviceKey: '', lastSyncedAt: null, status: 'unlinked', deviceName: '' };
  await saveState(currentState);
  showAlert('تم فصل الربط مع لوحة تحكم Vercel.');
  renderAll();
});

document.getElementById('btnSaveMaqam').addEventListener('click', async () => {
  const newToken = document.getElementById('maqamToken').value.trim();
  const baseUrl = document.getElementById('maqamBaseUrl').value.trim();
  const endpointPath = document.getElementById('maqamEndpoint').value.trim();
  const check = buildValidatedApiUrl({
    service: 'maqam',
    baseUrl,
    endpointPath,
    queryParams: { page: 0, size: 50 },
  });
  if (!check.ok) {
    return showAlert(`تعذر حفظ إعدادات المقام: ${check.error}`, true);
  }
  currentState.maqamConnection.baseUrl = check.normalizedBaseUrl;
  currentState.maqamConnection.endpointPath = endpointPath;
  currentState.maqamConnection.authScheme = document.getElementById('maqamAuthScheme').value;
  if (newToken) currentState.maqamConnection.token = newToken;
  document.getElementById('maqamToken').value = '';
  currentState = appendLog(currentState, 'info', 'تم التحقق من مسار المقام وحفظ الإعدادات والتوكن محلياً.');
  await saveState(currentState);
  showAlert('تم التحقق من الرابط وحفظ إعدادات المقام بنجاح.');
  renderAll();
});

document.getElementById('btnTestMaqam').addEventListener('click', async () => {
  const conn = currentState.maqamConnection;
  const res = await testMaqamConnection(conn);
  if (res.ok) {
    conn.status = 'connected';
    conn.lastSuccessAt = new Date().toISOString();
    conn.lastError = null;
    const schema = res.schema;
    const box = document.getElementById('maqamSchemaBox');
    box.classList.remove('hidden');
    box.textContent = `تم الاتصال عبر ${res.validatedUrl} · الصفحات المقروءة: ${res.pagesRead} · إجمالي السجلات: ${res.recordsFetched} · مسار البيانات: ${schema?.itemsPath || 'غير محدد'} · الحقول: ${(schema?.sampleKeys || []).join(', ')}`;
    currentState = appendLog(currentState, 'success', `نجح التشخيص الآمن للمقام (GET ${res.endpoint} · ${res.recordsFetched} سجل عبر ${res.pagesRead} صفحة بدون تعديل).`);
    showAlert(`تم الاتصال بالمقام بنجاح: ${res.recordsFetched} سجل عبر ${res.pagesRead} صفحة (قراءة فقط).`);
  } else {
    conn.status = res.authExpired ? 'expired' : 'error';
    conn.lastError = res.error;
    currentState = appendLog(currentState, 'error', res.error || 'فشل الاتصال بالمقام.');
    showAlert(res.error || 'فشل الاتصال بالمقام.', true);
  }
  await saveState(currentState);
  renderAll();
});

document.getElementById('btnDeleteMaqam').addEventListener('click', async () => {
  currentState.maqamConnection.token = '';
  currentState.maqamConnection.status = 'unconfigured';
  await saveState(currentState);
  showAlert('تم حذف توكن المقام.');
  renderAll();
});

document.getElementById('btnSaveRg').addEventListener('click', async () => {
  const newToken = document.getElementById('rgToken').value.trim();
  const baseUrl = document.getElementById('rgBaseUrl').value.trim();
  const readPath = document.getElementById('rgReadPath').value;
  const updatePath = document.getElementById('rgUpdatePath').value;

  if (readPath) {
    const readCheck = buildValidatedApiUrl({
      service: 'rentalgate',
      baseUrl,
      method: 'GET',
      endpointPath: readPath,
      queryParams: { page: 0, size: 20 },
    });
    if (!readCheck.ok) {
      return showAlert(`خطأ في مسار قراءة Rental Gate: ${readCheck.error}`, true);
    }
  }
  if (updatePath) {
    const updCheck = buildValidatedApiUrl({
      service: 'rentalgate',
      baseUrl,
      method: document.getElementById('rgUpdateMethod').value,
      endpointPath: updatePath,
      pathParams: { branchId: 'sample-branch', carId: 'sample-car' },
    });
    if (!updCheck.ok) {
      return showAlert(`خطأ في مسار تعديل Rental Gate: ${updCheck.error}`, true);
    }
  }

  currentState.rgConnection.baseUrl = baseUrl;
  currentState.rgConnection.authScheme = document.getElementById('rgAuthScheme').value;
  if (newToken) currentState.rgConnection.token = newToken;
  currentState.rgEndpoints.readInventoryPath = readPath;
  currentState.rgEndpoints.updateInventoryPath = updatePath;
  currentState.rgEndpoints.updateMethod = document.getElementById('rgUpdateMethod').value;
  currentState.rgEndpoints.updateBodyTemplate = document.getElementById('rgBodyTemplate').value.trim();
  currentState.rgEndpoints.docsConfirmed = document.getElementById('rgDocsConfirmed').checked;
  document.getElementById('rgToken').value = '';
  currentState = appendLog(currentState, 'info', 'تم التحقق من مسارات Rental Gate وحفظ الإعدادات محلياً.');
  await saveState(currentState);
  showAlert('تم التحقق من الروابط وحفظ إعدادات Rental Gate بنجاح.');
  renderAll();
});

document.getElementById('btnTestRg').addEventListener('click', async () => {
  const conn = currentState.rgConnection;
  const res = await testRentalGateConnection(conn, currentState.rgEndpoints);
  if (res.ok) {
    conn.status = 'connected';
    conn.lastSuccessAt = new Date().toISOString();
    conn.lastError = null;
    currentState = appendLog(currentState, 'success', `نجح التشخيص الآمن لـ Rental Gate (GET ${res.endpoint} · ${res.recordsFetched} سجل عبر ${res.pagesRead} صفحة بدون تعديل).`);
    showAlert(`تم الاتصال بـ Rental Gate بنجاح: ${res.recordsFetched} سجل عبر ${res.pagesRead} صفحة (قراءة فقط).`);
  } else {
    conn.status = res.authExpired ? 'expired' : 'error';
    conn.lastError = res.error;
    currentState = appendLog(currentState, 'error', res.error || 'فشل الاتصال بـ Rental Gate.');
    showAlert(res.error || 'فشل الاتصال بـ Rental Gate.', true);
  }
  await saveState(currentState);
  renderAll();
});

document.getElementById('btnDeleteRg').addEventListener('click', async () => {
  currentState.rgConnection.token = '';
  currentState.rgConnection.status = 'unconfigured';
  await saveState(currentState);
  showAlert('تم حذف توكن Rental Gate.');
  renderAll();
});

document.getElementById('synonymForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const canonical = document.getElementById('synCanonical').value.trim();
  const aliases = document.getElementById('synAliases').value.split(/[,،]/).map((s) => s.trim()).filter(Boolean);
  if (!canonical || aliases.length === 0) return;
  currentState.synonyms = [...(currentState.synonyms || []), { id: 'syn-' + Date.now(), canonical, aliases }];
  document.getElementById('synCanonical').value = '';
  document.getElementById('synAliases').value = '';
  await saveState(currentState);
  showAlert('تمت إضافة المرادف إلى القاموس.');
  renderAll();
});

document.getElementById('btnRefreshDryRun').addEventListener('click', () => renderDryRun());
document.getElementById('reportSearch').addEventListener('input', () => renderReports());

document.getElementById('btnExportCsv').addEventListener('click', () => {
  const rows = (currentState.syncHistory || []).flatMap((h) => h.rows || []);
  const headers = ['الوقت', 'الفرع', 'المقام', 'Rental Gate', 'السابق', 'الجديد', 'الفرق', 'الحالة'];
  const csvLines = [headers.join(',')];
  for (const r of rows) {
    csvLines.push([r.timestamp, r.branchName, r.maqamCarName, r.rgCarName, r.previousRgCount ?? '', r.newMaqamCount ?? '', r.diff ?? '', STATUS_AR[r.status] || r.status].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
  }
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `maqam-rg-report-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
});

(async () => {
  currentState = await loadState();
  renderAll();
})();

import { useState } from 'react';
import { ShieldAlert, CheckCircle2, Trash2, PlugZap, FileJson } from 'lucide-react';
import type {
  AuthScheme,
  MaqamFieldMapping,
  PersistedSyncState,
  RentalGateEndpointConfig,
} from '../core/types';
import type { DiscoveredSchema } from '../core/schemaInspector';
import { maskToken } from '../core/syncEngine';
import { formatArDateTime } from '../state/useSyncStore';

interface TokensAndApiViewProps {
  state: PersistedSyncState;
  discoveredMaqamSchema: DiscoveredSchema | null;
  discoveredRgSchema: DiscoveredSchema | null;
  onSaveMaqam: (u: {
    baseUrl: string;
    endpointPath: string;
    authScheme: AuthScheme;
    customHeaderName: string;
    newToken?: string;
  }) => void;
  onDeleteMaqamToken: () => void;
  onTestMaqam: () => Promise<boolean>;
  onSaveMaqamFields: (fields: MaqamFieldMapping) => void;
  onSaveRg: (
    conn: { baseUrl: string; authScheme: AuthScheme; customHeaderName: string; newToken?: string },
    endpoints: Partial<RentalGateEndpointConfig>
  ) => void;
  onDeleteRgToken: () => void;
  onTestRg: () => Promise<boolean>;
  onInspectJson: (target: 'maqam' | 'rg', rawJson: string) => void;
  onImportLiveMaqam: () => Promise<void>;
}

export function TokensAndApiView({
  state,
  discoveredMaqamSchema,
  discoveredRgSchema,
  onSaveMaqam,
  onDeleteMaqamToken,
  onTestMaqam,
  onSaveMaqamFields,
  onSaveRg,
  onDeleteRgToken,
  onTestRg,
  onInspectJson,
  onImportLiveMaqam,
}: TokensAndApiViewProps) {
  // Maqam form local state (never pre-fills raw token into input value!)
  const [mBaseUrl, setMBaseUrl] = useState(state.maqamConnection.baseUrl);
  const [mEndpoint, setMEndpoint] = useState(state.maqamConnection.endpointPath);
  const [mAuth, setMAuth] = useState<AuthScheme>(state.maqamConnection.authScheme);
  const [mCustomHeader, setMCustomHeader] = useState(state.maqamConnection.customHeaderName);
  const [mTokenInput, setMTokenInput] = useState('');

  // Maqam field mapping state
  const [mFields, setMFields] = useState<MaqamFieldMapping>(state.maqamFields);
  const [sampleJsonInput, setSampleJsonInput] = useState('');

  // Rental Gate form local state
  const [rBaseUrl, setRBaseUrl] = useState(state.rgConnection.baseUrl);
  const [rAuth, setRAuth] = useState<AuthScheme>(state.rgConnection.authScheme);
  const [rCustomHeader, setRCustomHeader] = useState(state.rgConnection.customHeaderName);
  const [rTokenInput, setRTokenInput] = useState('');
  const [rEndpoints, setREndpoints] = useState<RentalGateEndpointConfig>(state.rgEndpoints);

  const handleSaveMaqam = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveMaqam({
      baseUrl: mBaseUrl,
      endpointPath: mEndpoint,
      authScheme: mAuth,
      customHeaderName: mCustomHeader,
      newToken: mTokenInput || undefined,
    });
    setMTokenInput(''); // Clear input immediately so token is never shown in full
  };

  const handleSaveRg = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveRg(
      {
        baseUrl: rBaseUrl,
        authScheme: rAuth,
        customHeaderName: rCustomHeader,
        newToken: rTokenInput || undefined,
      },
      rEndpoints
    );
    setRTokenInput('');
  };

  return (
    <div className="space-y-6">
      {/* Mandatory Local Storage Security Notice */}
      <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-bold">سياسة أمان التوكنات والتخزين المحلي</div>
            <p className="leading-relaxed text-amber-900">
              لا يتم تخزين التوكن داخل الكود أو إرساله لأي جهة خارج نظامي المقام وRental Gate. بعد الحفظ يتم إخفاء التوكن بالكامل ولا يظهر في التقارير أو السجلات.
              {' '}
              <strong>تنبيه مهم:</strong> التخزين المحلي في متصفح Google Chrome (<span className="font-mono">chrome.storage.local</span> / <span className="font-mono">localStorage</span>) غير مشفّر افتراضياً، لذا يُنصح باستخدامه على جهاز عمل مؤمّن فقط.
            </p>
          </div>
        </div>
      </div>

      {/* Two Independent Account Configuration Sections */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Section 1: Maqam Account */}
        <form onSubmit={handleSaveMaqam} className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">حساب المقام (مصدر المخزون)</h2>
              <div className="mt-1 text-xs text-slate-500">
                لوحة الإدارة: <span className="font-mono" dir="ltr">https://admin.almaqamrc.com.sa/cars</span>
              </div>
            </div>
            <div className="text-left text-xs">
              <div className="font-semibold text-slate-800">
                الحالة: {state.maqamConnection.status === 'connected' ? 'متصل' : state.maqamConnection.status === 'expired' ? 'منتهي الصلاحية' : state.maqamConnection.status === 'error' ? 'خطأ اتصال' : 'غير مُعد'}
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-slate-500">
                آخر اتصال: {formatArDateTime(state.maqamConnection.lastSuccessAt)}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="maqam-base-url" className="mb-1 block text-xs font-semibold text-slate-700">
                رابط API الأساسي للمقام
              </label>
              <input
                id="maqam-base-url"
                type="url"
                dir="ltr"
                value={mBaseUrl}
                onChange={(e) => setMBaseUrl(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label htmlFor="maqam-endpoint" className="mb-1 block text-xs font-semibold text-slate-700">
                مسار قراءة عدد السيارات المتاحة (يدعم تعدد الصفحات page=0..N &amp; size=50)
              </label>
              <input
                id="maqam-endpoint"
                type="text"
                dir="ltr"
                value={mEndpoint}
                onChange={(e) => setMEndpoint(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="maqam-auth" className="mb-1 block text-xs font-semibold text-slate-700">
                  طريقة المصادقة في المقام
                </label>
                <select
                  id="maqam-auth"
                  value={mAuth}
                  onChange={(e) => setMAuth(e.target.value as AuthScheme)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="bearer">Authorization: Bearer</option>
                  <option value="token">Authorization: Token</option>
                  <option value="x-api-key">X-API-Key</option>
                  <option value="custom">ترويسة مخصصة</option>
                </select>
              </div>
              {mAuth === 'custom' && (
                <div>
                  <label htmlFor="maqam-custom-header" className="mb-1 block text-xs font-semibold text-slate-700">
                    اسم الترويسة المخصصة
                  </label>
                  <input
                    id="maqam-custom-header"
                    type="text"
                    dir="ltr"
                    value={mCustomHeader}
                    onChange={(e) => setMCustomHeader(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
              )}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="maqam-token" className="text-xs font-semibold text-slate-700">
                  توكن حساب المقام
                </label>
                <span className="font-mono text-xs text-slate-500" data-testid="maqam-masked-token">
                  المحفوظ: {maskToken(state.maqamConnection.token)}
                </span>
              </div>
              <input
                id="maqam-token"
                type="password"
                dir="ltr"
                autoComplete="off"
                placeholder="أدخل التوكن الجديد هنا لحفظه أو استبداله..."
                value={mTokenInput}
                onChange={(e) => setMTokenInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          </div>

          {state.maqamConnection.lastError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {state.maqamConnection.lastError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            >
              حفظ توكن المقام
            </button>
            <button
              type="button"
              onClick={() => void onTestMaqam()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <PlugZap className="h-4 w-4" aria-hidden="true" />
              اختبار اتصال المقام
            </button>
            <button
              type="button"
              onClick={() => void onImportLiveMaqam()}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              قراءة جميع الصفحات
            </button>
            {state.maqamConnection.token && (
              <button
                type="button"
                onClick={onDeleteMaqamToken}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                حذف التوكن
              </button>
            )}
          </div>
        </form>

        {/* Section 2: Rental Gate Account + Official API Documentation Gate */}
        <form onSubmit={handleSaveRg} className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">حساب Rental Gate (النظام المستهدف)</h2>
              <div className="mt-1 text-xs text-slate-500">
                لوحة الإدارة: <span className="font-mono" dir="ltr">https://admin.rentalgate.net/dashboard/</span>
              </div>
            </div>
            <div className="text-left text-xs">
              <div className="font-semibold text-slate-800">
                الحالة: {state.rgConnection.status === 'connected' ? 'متصل' : state.rgConnection.status === 'expired' ? 'منتهي الصلاحية' : state.rgConnection.status === 'error' ? 'خطأ اتصال' : 'غير مُعد'}
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-slate-500">
                آخر اتصال: {formatArDateTime(state.rgConnection.lastSuccessAt)}
              </div>
            </div>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
            <strong>ملاحظة التوثيق الفعلي لـ Rental Gate:</strong> التوثيق البرمجي لـ <span className="font-mono">api.rentalgate.net</span> غير منشور للعامة، ولذلك لا يقوم النظام باختراع أي مسار تعديل تلقائياً. يرجى إدخال مسار قراءة المخزون ومسار تعديل المخزون وصيغة الطلب من التوثيق الرسمي لـ Rental Gate قبل تفعيل التحديث الحقيقي.
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="rg-base-url" className="mb-1 block text-xs font-semibold text-slate-700">
                رابط API الأساسي لـ Rental Gate
              </label>
              <input
                id="rg-base-url"
                type="url"
                dir="ltr"
                value={rBaseUrl}
                onChange={(e) => setRBaseUrl(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="rg-auth" className="mb-1 block text-xs font-semibold text-slate-700">
                  طريقة المصادقة (مستقلة عن المقام)
                </label>
                <select
                  id="rg-auth"
                  value={rAuth}
                  onChange={(e) => setRAuth(e.target.value as AuthScheme)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="bearer">Authorization: Bearer</option>
                  <option value="token">Authorization: Token</option>
                  <option value="x-api-key">X-API-Key</option>
                  <option value="custom">ترويسة مخصصة</option>
                </select>
              </div>
              {rAuth === 'custom' && (
                <div>
                  <label htmlFor="rg-custom-header" className="mb-1 block text-xs font-semibold text-slate-700">
                    اسم الترويسة المخصصة
                  </label>
                  <input
                    id="rg-custom-header"
                    type="text"
                    dir="ltr"
                    value={rCustomHeader}
                    onChange={(e) => setRCustomHeader(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
              )}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="rg-token" className="text-xs font-semibold text-slate-700">
                  توكن حساب Rental Gate
                </label>
                <span className="font-mono text-xs text-slate-500" data-testid="rg-masked-token">
                  المحفوظ: {maskToken(state.rgConnection.token)}
                </span>
              </div>
              <input
                id="rg-token"
                type="password"
                dir="ltr"
                autoComplete="off"
                placeholder="أدخل توكن Rental Gate هنا لحفظه أو استبداله..."
                value={rTokenInput}
                onChange={(e) => setRTokenInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="rg-read-path" className="mb-1 block text-xs font-semibold text-slate-700">
                  مسار قراءة المخزون (من التوثيق)
                </label>
                <input
                  id="rg-read-path"
                  type="text"
                  dir="ltr"
                  placeholder="مثال: fleet/inventory"
                  value={rEndpoints.readInventoryPath}
                  onChange={(e) => setREndpoints({ ...rEndpoints, readInventoryPath: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="rg-update-path" className="mb-1 block text-xs font-semibold text-slate-700">
                  مسار تعديل المخزون (من التوثيق)
                </label>
                <input
                  id="rg-update-path"
                  type="text"
                  dir="ltr"
                  placeholder="مثال: fleet/inventory/{{carId}}"
                  value={rEndpoints.updateInventoryPath}
                  onChange={(e) => setREndpoints({ ...rEndpoints, updateInventoryPath: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="rg-update-method" className="mb-1 block text-xs font-semibold text-slate-700">
                  طريقة التعديل
                </label>
                <select
                  id="rg-update-method"
                  value={rEndpoints.updateMethod}
                  onChange={(e) =>
                    setREndpoints({ ...rEndpoints, updateMethod: e.target.value as 'PUT' | 'PATCH' | 'POST' })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                >
                  <option value="PUT">PUT</option>
                  <option value="PATCH">PATCH</option>
                  <option value="POST">POST</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="rg-body-template" className="mb-1 block text-xs font-semibold text-slate-700">
                  قالب بيانات طلب التعديل (JSON)
                </label>
                <input
                  id="rg-body-template"
                  type="text"
                  dir="ltr"
                  value={rEndpoints.updateBodyTemplate}
                  onChange={(e) => setREndpoints({ ...rEndpoints, updateBodyTemplate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 pt-1 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={rEndpoints.docsConfirmed}
                onChange={(e) => setREndpoints({ ...rEndpoints, docsConfirmed: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>أؤكد أن روابط وحقول Rental Gate أعلاه مأخوذة من التوثيق الفعلي وأن التوكن يملك صلاحية التعديل</span>
            </label>
          </div>

          {state.rgConnection.lastError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {state.rgConnection.lastError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            >
              حفظ إعدادات Rental Gate
            </button>
            <button
              type="button"
              onClick={() => void onTestRg()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <PlugZap className="h-4 w-4" aria-hidden="true" />
              اختبار اتصال Rental Gate
            </button>
            {state.rgConnection.token && (
              <button
                type="button"
                onClick={onDeleteRgToken}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                حذف التوكن
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Live API Field Inspector & Mapper (Never Guess Field Names!) */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              فاحص الحقول الفعلية لاستجابة API (بدون افتراض أسماء حقول)
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              عند اختبار الاتصال أو لصق عينة JSON حقيقية من استجابة API المقام، يعرض الفاحص أسماء الحقول الفعلية لتأكيدها قبل المزامنة.
            </p>
          </div>
          {state.maqamFields.confirmed && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              خريطة حقول المقام مؤكدة
            </span>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <label htmlFor="sample-json-paste" className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <FileJson className="h-4 w-4 text-slate-500" aria-hidden="true" />
              لصق عينة استجابة JSON فعلية من API لفحص الحقول
            </label>
            <textarea
              id="sample-json-paste"
              rows={5}
              dir="ltr"
              placeholder='{"content":[{"carId":1,"carName":"Toyota Camry 2026","branchId":10,"branchName":"مكة","availableCount":5}],"totalPages":3}'
              value={sampleJsonInput}
              onChange={(e) => setSampleJsonInput(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onInspectJson('maqam', sampleJsonInput)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                فحص كاستجابة المقام
              </button>
              <button
                type="button"
                onClick={() => onInspectJson('rg', sampleJsonInput)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                فحص كاستجابة Rental Gate
              </button>
            </div>

            {discoveredMaqamSchema && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="font-semibold text-slate-800">
                  الحقول المكتشفة في المقام (المسار:{' '}
                  <span className="font-mono">{discoveredMaqamSchema.itemsPath || 'غير محدد'}</span> · عدد العناصر:{' '}
                  <span className="font-mono tabular-nums">{discoveredMaqamSchema.totalItemsInSample}</span>)
                </div>
                <div className="mt-2 font-mono text-slate-600" dir="ltr">
                  {discoveredMaqamSchema.sampleKeys.join(' , ') || 'لم يتم العثور على حقول'}
                </div>
              </div>
            )}

            {discoveredRgSchema && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="font-semibold text-slate-800">
                  الحقول المكتشفة في Rental Gate (المسار:{' '}
                  <span className="font-mono">{discoveredRgSchema.itemsPath || 'غير محدد'}</span>)
                </div>
                <div className="mt-2 font-mono text-slate-600" dir="ltr">
                  {discoveredRgSchema.sampleKeys.join(' , ') || 'لم يتم العثور على حقول'}
                </div>
              </div>
            )}
          </div>

          {/* Confirmed Maqam Field Mapping Inputs */}
          <div className="space-y-3">
            <div className="text-xs font-semibold text-slate-700">تعيين وتأكيد حقول استجابة المقام</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldInput
                id="mf-items"
                label="مسار مصفوفة السيارات"
                value={mFields.itemsPath}
                onChange={(v) => setMFields({ ...mFields, itemsPath: v })}
                placeholder="content أو data.items"
              />
              <FieldInput
                id="mf-pages"
                label="مسار عدد الصفحات الكلي"
                value={mFields.totalPagesPath}
                onChange={(v) => setMFields({ ...mFields, totalPagesPath: v })}
                placeholder="totalPages"
              />
              <FieldInput
                id="mf-car-id"
                label="حقل معرف السيارة"
                value={mFields.carIdField}
                onChange={(v) => setMFields({ ...mFields, carIdField: v })}
                placeholder="carId"
              />
              <FieldInput
                id="mf-car-name"
                label="حقل اسم السيارة"
                value={mFields.carNameField}
                onChange={(v) => setMFields({ ...mFields, carNameField: v })}
                placeholder="carName"
              />
              <FieldInput
                id="mf-branch-id"
                label="حقل معرف الفرع"
                value={mFields.branchIdField}
                onChange={(v) => setMFields({ ...mFields, branchIdField: v })}
                placeholder="branchId"
              />
              <FieldInput
                id="mf-branch-name"
                label="حقل اسم الفرع"
                value={mFields.branchNameField}
                onChange={(v) => setMFields({ ...mFields, branchNameField: v })}
                placeholder="branchName"
              />
              <FieldInput
                id="mf-count"
                label="حقل عدد السيارات المتاحة"
                value={mFields.availableCountField}
                onChange={(v) => setMFields({ ...mFields, availableCountField: v })}
                placeholder="availableCount"
              />
              <FieldInput
                id="mf-year"
                label="حقل سنة الموديل (اختياري)"
                value={mFields.modelYearField}
                onChange={(v) => setMFields({ ...mFields, modelYearField: v })}
                placeholder="modelYear"
              />
            </div>
            <button
              type="button"
              onClick={() => onSaveMaqamFields({ ...mFields, confirmed: true })}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              تأكيد وحفظ أسماء حقول المقام
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function FieldInput({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  placeholder: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-slate-600">
        {label}
      </label>
      <input
        id={id}
        type="text"
        dir="ltr"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
      />
    </div>
  );
}

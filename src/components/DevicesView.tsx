'use client';

import { useState } from 'react';
import { Monitor, Plus, Trash2, Copy, Check, ShieldAlert } from 'lucide-react';
import type { ConnectedDevice } from '@/lib/serverStore';

interface DevicesViewProps {
  devices: ConnectedDevice[];
  onCreateDevice: (deviceName: string) => Promise<string | null>;
  onRevokeDevice: (deviceId: string) => Promise<void>;
}

const CONN_AR: Record<string, { text: string; cls: string }> = {
  connected: { text: 'متصل', cls: 'text-emerald-700' },
  expired: { text: 'انتهت صلاحية التوكن', cls: 'text-red-700' },
  error: { text: 'خطأ اتصال', cls: 'text-red-700' },
  unconfigured: { text: 'غير مُعد محلياً', cls: 'text-slate-500' },
  testing: { text: 'جارٍ الفحص', cls: 'text-amber-700' },
};

function fmtTime(iso: string | null) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-SA', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

export function DevicesView({ devices, onCreateDevice, onRevokeDevice }: DevicesViewProps) {
  const [deviceName, setDeviceName] = useState('');
  const [creating, setCreating] = useState(false);
  const [newKeyOnce, setNewKeyOnce] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceName.trim()) return;
    setCreating(true);
    try {
      const key = await onCreateDevice(deviceName.trim());
      if (key) {
        setNewKeyOnce(key);
        setDeviceName('');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    if (!newKeyOnce) return;
    try {
      await navigator.clipboard.writeText(newKeyOnce);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const activeDevices = devices.filter((d) => !d.revoked);

  return (
    <div className="space-y-6">
      {/* Architecture Security Notice */}
      <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <div className="font-bold">فصل الصلاحيات وحماية التوكنات على كل جهاز</div>
            <p className="mt-1 leading-relaxed text-amber-900">
              تنفّذ إضافة <strong>Chrome Manifest V3</strong> المزامنة الفعلية كل <strong>15 دقيقة</strong> عبر <span className="font-mono">Chrome Alarms API</span> فقط أثناء تشغيل المتصفح (بدون Vercel Cron). تبقى توكنات المقام وRental Gate محفوظة محلياً داخل الإضافة على كل جهاز ولا تُرسل إلى Vercel أو Supabase إطلاقاً؛ ويقتصر الاتصال بلوحة التحكم على مزامنة المطابقات ورفع التقارير وحالة الأجهزة عبر مفتاح ربط الجهاز.
            </p>
          </div>
        </div>
      </div>

      {/* Pair New Chrome Extension Device */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-bold text-slate-900">ربط جهاز جديد (إضافة Chrome)</h2>
        <p className="mt-1 text-sm text-slate-600">
          أنشئ مفتاح ربط خاصاً بكل جهاز يعمل عليه متصفح Chrome، ثم الصقه داخل تبويب «الربط مع لوحة تحكم Vercel» في الإضافة.
        </p>

        <form onSubmit={handleCreate} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            aria-label="اسم الجهاز الجديد"
            required
            placeholder="مثال: جهاز فرع مكة - الموظف أحمد"
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {creating ? 'جارٍ الإنشاء...' : 'إنشاء مفتاح ربط جهاز'}
          </button>
        </form>

        {newKeyOnce && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
            <div className="text-xs font-bold text-emerald-900">
              مفتاح ربط الجهاز (يُعرض مرة واحدة فقط — انسخه الآن والصقه في إضافة Chrome):
            </div>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
              <code
                dir="ltr"
                data-testid="device-pairing-key-once"
                className="flex-1 break-all rounded-md border border-emerald-200 bg-white px-3 py-2 text-left font-mono text-xs text-slate-900"
              >
                {newKeyOnce}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'تم النسخ' : 'نسخ المفتاح'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Connected Devices Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <Monitor className="h-5 w-5 text-teal-700" aria-hidden="true" />
            <h3 className="text-base font-bold text-slate-900">
              حالة الأجهزة المتصلة ({activeDevices.length} نشط)
            </h3>
          </div>
          <span className="text-xs text-slate-500">المزامنة التلقائية تعمل فقط أثناء فتح Chrome</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">الجهاز والمتصفح</th>
                <th className="px-4 py-3">المزامنة التلقائية (15 د)</th>
                <th className="px-4 py-3">حالة المقام (محلياً)</th>
                <th className="px-4 py-3">حالة Rental Gate (محلياً)</th>
                <th className="px-4 py-3">آخر اتصال / مزامنة</th>
                <th className="px-4 py-3">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {devices.map((dev) => {
                const mq = CONN_AR[dev.maqamStatus] ?? CONN_AR.unconfigured;
                const rg = CONN_AR[dev.rgStatus] ?? CONN_AR.unconfigured;
                return (
                  <tr key={dev.id} className={dev.revoked ? 'bg-slate-50 opacity-60' : 'hover:bg-slate-50/70'}>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">{dev.deviceName}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        <span>{dev.browserInfo}</span>
                        <span className="mx-1.5">·</span>
                        <span className="font-mono" dir="ltr">{dev.pairingKeyPrefix}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold">
                      {dev.revoked ? (
                        <span className="text-red-700">ملغى الصلاحية</span>
                      ) : dev.autoSyncEnabled ? (
                        <span className="text-emerald-700">مفعّلة (أثناء تشغيل Chrome)</span>
                      ) : (
                        <span className="text-slate-500">متوقفة</span>
                      )}
                    </td>
                    <td className={`px-4 py-3.5 text-xs font-semibold ${mq.cls}`}>{mq.text}</td>
                    <td className={`px-4 py-3.5 text-xs font-semibold ${rg.cls}`}>{rg.text}</td>
                    <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-slate-600">
                      <div>نبضة: {fmtTime(dev.lastHeartbeatAt)}</div>
                      <div className="text-slate-400">مزامنة: {fmtTime(dev.lastSyncAt)}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      {!dev.revoked ? (
                        <button
                          type="button"
                          onClick={() => void onRevokeDevice(dev.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          إلغاء الربط
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">تم الإلغاء</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

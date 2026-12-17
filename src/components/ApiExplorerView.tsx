'use client';

import { useState } from 'react';
import { Loader2, SearchCode, ShieldAlert } from 'lucide-react';
import type { LanguageCode, PlatformId } from '@/core/types';

interface ExplorerResult {
  ok: boolean;
  error?: string;
  validatedUrl?: string;
  warnings?: string[];
  parsed?: {
    baseUrl: string;
    path: string;
    method: string;
    queryParams: Record<string, string>;
    paginationParams: {
      pageParam: string | null;
      pageValue: string | null;
      sizeParam: string | null;
      sizeValue: string | null;
    };
  };
  probeReport?: {
    httpStatus: number;
    errorCategory: string;
    responseError: string | null;
    sanitizedBodySnippet: string;
    authenticationStatus: string;
    authenticationDetail: string;
    paginationStatus: {
      format: string;
      pagesRead: number;
      recordsFetched: number;
      totalPagesReported: number | null;
      sampleFields: string[];
    };
    sentHeadersSummary: Record<string, string>;
  } | null;
}

interface ApiExplorerViewProps {
  lang: LanguageCode;
  onRunExplorer: (payload: {
    service: PlatformId;
    rawInput: string;
    executeLive: boolean;
  }) => Promise<ExplorerResult>;
}

const PRESETS: Array<{ service: PlatformId; label: string; input: string }> = [
  {
    service: 'maqam',
    label: 'Al Maqam · Availability Count',
    input: 'https://elmakam.net/api/cars/admin-filter/availability-count?page=0&size=50',
  },
  {
    service: 'rentalgate',
    label: 'Rental Gate · Cars Search',
    input: 'https://api.rentalgate.net/api/cars/search?page=0&size=20',
  },
  {
    service: 'rentalgate',
    label: 'Rental Gate · Company Car Branches',
    input: 'https://api.rentalgate.net/api/company-car-branches?page=0&size=20',
  },
  {
    service: 'rentalgate',
    label: 'Rental Gate · Branches',
    input: '/branches?page=0&size=20',
  },
];

export function ApiExplorerView({ lang, onRunExplorer }: ApiExplorerViewProps) {
  const isEn = lang === 'en';
  const [service, setService] = useState<PlatformId>('maqam');
  const [rawInput, setRawInput] = useState(
    'https://elmakam.net/api/cars/admin-filter/availability-count?page=0&size=50'
  );
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ExplorerResult | null>(null);

  const run = async (executeLive: boolean) => {
    setRunning(true);
    try {
      const res = await onRunExplorer({ service, rawInput, executeLive });
      setResult(res);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-teal-700">
              Read-Only GET Explorer · Zero Write Guarantee
            </div>
            <h2 className="mt-1 text-base font-bold text-slate-900">
              {isEn ? 'API Explorer & Automatic URL Parser' : 'مستكشف واجهات API ومحلل الروابط التلقائي (API Explorer)'}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              أدخل رابطاً كاملاً أو مساراً نسبياً لاستخراج Base URL وPath ومعاملات الاستعلام وPagination تلقائياً، مع منع تكرار <span className="font-mono">/api/api</span> ومنع تنفيذ أي عملية كتابة (PUT/PATCH/POST/DELETE).
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['maqam', 'rentalgate'] as PlatformId[]).map((svc) => (
              <button
                key={svc}
                type="button"
                onClick={() => setService(svc)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  service === svc ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {svc === 'maqam' ? 'Al Maqam' : 'Rental Gate'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setService(p.service);
                setRawInput(p.input);
              }}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            dir="ltr"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="https://api.rentalgate.net/api/cars/search?page=0&size=20"
            className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
          />
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={running}
              onClick={() => void run(false)}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              تحليل الرابط فقط
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => void run(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SearchCode className="h-3.5 w-3.5" />}
              <span>اختبار GET حي</span>
            </button>
          </div>
        </div>
      </section>

      {result && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          {result.error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{result.error}</span>
            </div>
          )}

          {result.parsed && (
            <div className="grid gap-3 border-b border-slate-100 pb-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <div className="text-slate-500">HTTP Method</div>
                <div className="mt-0.5 font-mono font-bold text-slate-900">{result.parsed.method}</div>
              </div>
              <div>
                <div className="text-slate-500">Base URL</div>
                <div className="mt-0.5 truncate font-mono font-semibold text-slate-900" dir="ltr">
                  {result.parsed.baseUrl}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Clean Path</div>
                <div className="mt-0.5 truncate font-mono font-semibold text-slate-900" dir="ltr">
                  {result.parsed.path}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Pagination Params</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-900" dir="ltr">
                  {result.parsed.paginationParams.pageParam || '—'} /{' '}
                  {result.parsed.paginationParams.sizeParam || '—'}
                </div>
              </div>
            </div>
          )}

          {result.validatedUrl && (
            <div className="text-xs">
              <span className="text-slate-500">الرابط المعتمد نهائياً: </span>
              <span className="font-mono text-teal-800" dir="ltr">
                {result.validatedUrl}
              </span>
            </div>
          )}

          {result.probeReport && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  HTTP Status:{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {result.probeReport.httpStatus}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  التصنيف: <strong className="font-mono">{result.probeReport.errorCategory}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Pagination: <strong className="font-mono">{result.probeReport.paginationStatus.format}</strong> (
                  {result.probeReport.paginationStatus.recordsFetched} سجل)
                </span>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-700">
                <div>{result.probeReport.authenticationDetail}</div>
                {result.probeReport.sanitizedBodySnippet && (
                  <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-slate-800" dir="ltr">
                    {result.probeReport.sanitizedBodySnippet}
                  </pre>
                )}
              </div>

              {result.probeReport.paginationStatus.sampleFields.length > 0 && (
                <div>
                  <div className="mb-1 font-semibold text-slate-700">الحقول المكتشفة من الاستجابة الفعلية:</div>
                  <div className="font-mono text-[11px] text-slate-600" dir="ltr">
                    {result.probeReport.paginationStatus.sampleFields.join(' · ')}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

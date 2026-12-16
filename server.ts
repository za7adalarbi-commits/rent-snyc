import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { buildZipArchive, type ZipInputFile } from './src/core/zipAndExcel';

const PORT = 3000;
const EXTENSION_DIR = path.resolve(process.cwd(), 'extension');

// Strict host allowlist for SSRF protection — only Maqam and Rental Gate HTTPS hosts
const ALLOWED_API_HOSTS = new Set([
  'elmakam.net',
  'admin.almaqamrc.com.sa',
  'api.rentalgate.net',
  'admin.rentalgate.net',
]);

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH']);

function collectExtensionFiles(dir: string, rootDir: string): Array<{ relPath: string; absPath: string; isBinary: boolean }> {
  const results: Array<{ relPath: string; absPath: string; isBinary: boolean }> = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const absPath = path.resolve(dir, entry.name);
    // Strict path confinement check
    if (!absPath.startsWith(rootDir + path.sep)) continue;

    if (entry.isDirectory()) {
      results.push(...collectExtensionFiles(absPath, rootDir));
    } else if (entry.isFile()) {
      const relPath = path.relative(rootDir, absPath).split(path.sep).join('/');
      const isBinary = /\.(png|jpg|jpeg|ico|webp)$/i.test(entry.name);
      results.push({ relPath, absPath, isBinary });
    }
  }
  return results.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

function validateProxyUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('رابط API غير صالح.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('مرفوض لأسباب أمنية: يُسمح ببروتوكول HTTPS فقط.');
  }

  const host = parsed.hostname.toLowerCase();
  // Explicitly reject IP literals, loopback, and private/metadata hosts
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    !ALLOWED_API_HOSTS.has(host)
  ) {
    throw new Error(`النطاق (${host}) غير مصرح به. النطاقات المسموحة هي المقام وRental Gate فقط.`);
  }

  return parsed;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // 1. List Chrome Extension files for inspection (never includes user tokens)
  app.get('/api/extension/files', (_req, res) => {
    try {
      const files = collectExtensionFiles(EXTENSION_DIR, EXTENSION_DIR).map((f) => {
        const stat = fs.statSync(f.absPath);
        return {
          path: f.relPath,
          size: stat.size,
          isBinary: f.isBinary,
          preview: f.isBinary ? null : fs.readFileSync(f.absPath, 'utf8'),
        };
      });
      res.json({ ok: true, count: files.length, files });
    } catch {
      res.status(500).json({ ok: false, error: 'تعذر قراءة ملفات إضافة Chrome.' });
    }
  });

  // 2. Download ready-to-install Chrome Extension ZIP archive
  app.get('/api/extension/download-zip', (_req, res) => {
    try {
      const entries = collectExtensionFiles(EXTENSION_DIR, EXTENSION_DIR);
      const zipInputs: ZipInputFile[] = entries.map((f) => ({
        name: f.relPath,
        content: new Uint8Array(fs.readFileSync(f.absPath)),
      }));
      const zipBuffer = buildZipArchive(zipInputs);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="maqam-rentalgate-sync-extension.zip"');
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(Buffer.from(zipBuffer));
    } catch {
      res.status(500).json({ ok: false, error: 'تعذر إنشاء حزمة ZIP للإضافة.' });
    }
  });

  // 3. SSRF-Hardened HTTPS Proxy for Live Testing Maqam & Rental Gate APIs
  // Tokens are passed per-request strictly in memory, NEVER logged and NEVER persisted on server.
  app.post('/api/proxy/request', async (req, res) => {
    try {
      const { url, method = 'GET', authScheme = 'bearer', customHeaderName = 'Authorization', token = '', body } =
        req.body ?? {};

      if (typeof url !== 'string' || !url.trim()) {
        return res.status(400).json({ ok: false, status: 400, error: 'رابط الطلب مطلوب.' });
      }

      const upperMethod = String(method).toUpperCase();
      if (!ALLOWED_METHODS.has(upperMethod)) {
        return res.status(400).json({ ok: false, status: 400, error: 'طريقة HTTP غير مدعومة.' });
      }

      const validatedUrl = validateProxyUrl(url.trim());

      const headers: Record<string, string> = {
        Accept: 'application/json',
      };

      const cleanToken = typeof token === 'string' ? token.trim() : '';
      if (cleanToken) {
        if (authScheme === 'bearer') {
          headers['Authorization'] = `Bearer ${cleanToken}`;
        } else if (authScheme === 'token') {
          headers['Authorization'] = `Token ${cleanToken}`;
        } else if (authScheme === 'x-api-key') {
          headers['X-API-Key'] = cleanToken;
        } else if (authScheme === 'custom') {
          const safeHeader = String(customHeaderName || 'Authorization').replace(/[^\w-]/g, '');
          if (safeHeader) headers[safeHeader] = cleanToken;
        }
      }

      let payloadBody: string | undefined;
      if (upperMethod !== 'GET' && body !== undefined && body !== null) {
        headers['Content-Type'] = 'application/json';
        payloadBody = typeof body === 'string' ? body : JSON.stringify(body);
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      try {
        const upstream = await fetch(validatedUrl.toString(), {
          method: upperMethod,
          headers,
          body: payloadBody,
          signal: controller.signal,
          redirect: 'manual', // Prevent open redirects to non-allowlisted hosts
        });
        clearTimeout(timeout);

        const contentType = upstream.headers.get('content-type') || '';
        const text = await upstream.text();
        let parsedData: unknown = text;
        if (contentType.includes('application/json')) {
          try {
            parsedData = JSON.parse(text);
          } catch {
            parsedData = text;
          }
        }

        const authExpired = upstream.status === 401 || upstream.status === 403;
        return res.status(200).json({
          ok: upstream.ok,
          status: upstream.status,
          authExpired,
          error: upstream.ok
            ? null
            : authExpired
              ? `انتهت صلاحية التوكن أو لا يملك الصلاحية (HTTP ${upstream.status}).`
              : `استجابة خطأ من الخادم (HTTP ${upstream.status}).`,
          data: parsedData,
        });
      } catch (fetchErr: unknown) {
        clearTimeout(timeout);
        const msg = fetchErr instanceof Error ? fetchErr.message : 'فشل الاتصال بالخادم الخارجي.';
        return res.status(200).json({
          ok: false,
          status: 0,
          authExpired: false,
          error: `تعذر الوصول إلى الخادم: ${msg}`,
          data: null,
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'طلب غير صالح.';
      return res.status(400).json({ ok: false, status: 400, authExpired: false, error: message, data: null });
    }
  });

  // Mount Vite middleware in dev or serve static production build
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Maqam – Rental Gate Inventory Sync server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

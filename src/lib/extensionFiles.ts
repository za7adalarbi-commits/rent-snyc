import fs from 'node:fs';
import path from 'node:path';
import { buildZipArchive, type ZipInputFile } from '../core/zipAndExcel';

const EXTENSION_DIR = path.resolve(process.cwd(), 'extension');

export interface ExtensionFileMeta {
  path: string;
  size: number;
  isBinary: boolean;
  preview: string | null;
}

function collectFiles(
  dir: string,
  rootDir: string
): Array<{ relPath: string; absPath: string; isBinary: boolean }> {
  const out: Array<{ relPath: string; absPath: string; isBinary: boolean }> = [];
  if (!fs.existsSync(dir)) return out;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const absPath = path.resolve(dir, entry.name);
    // Strict path confinement check
    if (!absPath.startsWith(rootDir + path.sep)) continue;

    if (entry.isDirectory()) {
      out.push(...collectFiles(absPath, rootDir));
    } else if (entry.isFile()) {
      const relPath = path.relative(rootDir, absPath).split(path.sep).join('/');
      const isBinary = /\.(png|jpg|jpeg|ico|webp)$/i.test(entry.name);
      out.push({ relPath, absPath, isBinary });
    }
  }
  return out.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

export function listExtensionFiles(): ExtensionFileMeta[] {
  return collectFiles(EXTENSION_DIR, EXTENSION_DIR).map((f) => {
    const stat = fs.statSync(f.absPath);
    return {
      path: f.relPath,
      size: stat.size,
      isBinary: f.isBinary,
      preview: f.isBinary ? null : fs.readFileSync(f.absPath, 'utf8'),
    };
  });
}

export function buildExtensionZipBuffer(): Uint8Array {
  const files = collectFiles(EXTENSION_DIR, EXTENSION_DIR);
  const inputs: ZipInputFile[] = files.map((f) => ({
    name: f.relPath,
    content: new Uint8Array(fs.readFileSync(f.absPath)),
  }));
  return buildZipArchive(inputs);
}

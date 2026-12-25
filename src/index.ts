import type { Plugin } from 'vite';
export interface PdfPagesOptions {
  /** Render width in pixels. Default 2048. */
  width?: number;
  /** WebP quality from 1 to 100. Default 90. */
  quality?: number;
}
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { PDFiumLibrary, type PDFiumDocument } from '@hyzyla/pdfium';
import sharp from 'sharp';
import { normalizePath } from 'vite';

function integer(value: string | number | null, name: string, max: number) {
  if (!/^[1-9]\d*$/.test(String(value)) || Number(value) > max) {
    throw new Error(name + ' must be an integer from 1 to ' + max);
  }
  return Number(value);
}

async function render(doc: PDFiumDocument, index: number, width: number, quality: number, file: string) {
  if ((await stat(file).catch(() => null))?.size) return;
  const page = doc.getPage(index);
  const temp = file + '.' + randomUUID();
  try {
    const { originalWidth, originalHeight } = page.getOriginalSize();
    const height = Math.max(1, Math.round(width * originalHeight / originalWidth));
    if (!Number.isFinite(height) || height > 16383 || width * height > 40000000) {
      throw new Error('Page ' + (index + 1) + ' is too large. Reduce width.');
    }
    const result = await page.render({ width, height });
    await sharp(result.data, {
      raw: { width: result.width, height: result.height, channels: 4 }
    }).webp({ quality }).toFile(temp);
    await rename(temp, file);
  } finally {
    page.close();
    await rm(temp, { force: true });
  }
}

export default function pdfPages(options: PdfPagesOptions = {}): Plugin {
  let root: string;
  let publicDir: string;
  // Serialize high-resolution renders to bound peak memory.
  let queue = Promise.resolve();
  return {
    name: 'vite-plugin-pdf-pages',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
      publicDir = config.publicDir;
    },
    async load(id) {
      const split = id.indexOf('?');
      if (split < 0 || !/\.pdf$/i.test(id.slice(0, split))) return;
      const query = new URLSearchParams(id.slice(split + 1));
      const all = query.has('pages');
      if (!all && !query.has('page')) return;
      if (query.getAll('pages').length + query.getAll('page').length !== 1 ||
          query.get('pages') || query.has('url') || query.has('raw')) {
        throw new Error('Use either ?pages or ?page=N on a PDF import');
      }
      const width = integer(query.get('width') ?? options.width ?? 2048, 'width', 16383);
      const quality = integer(query.get('quality') ?? options.quality ?? 90, 'quality', 100);
      const source = await realpath(id.slice(0, split));
      const base = await realpath(root);
      const local = relative(base, source);
      if (isAbsolute(local) || local.startsWith('..' + sep) ||
          (publicDir && source.startsWith(publicDir.split('/').join(sep) + sep))) {
        throw new Error('Import a PDF inside the project root and outside public/: ' + source);
      }
      this.addWatchFile(source);
      const task = queue.then(async () => {
        const bytes = await readFile(source);
        const hash = createHash('sha256').update('v1:' + width + ':' + quality + ':').update(bytes).digest('hex');
        const dir = join(base, '.pdf-pages', hash);
        await mkdir(dir, { recursive: true });
        const library = await PDFiumLibrary.init();
        try {
          const doc = await library.loadDocument(bytes);
          try {
            const count = doc.getPageCount();
            const first = all ? 1 : integer(query.get('page'), 'page', count);
            const imports = [];
            const names = [];
            for (let n = first; n <= (all ? count : first); n++) {
              const file = join(dir, n + '.webp');
              await render(doc, n - 1, width, quality, file);
              const name = 'page' + n;
              names.push(name);
              imports.push('import ' + name + ' from ' + JSON.stringify('/' + normalizePath(relative(base, file))) + ';');
            }
            return imports.join('\n') + '\nexport default ' + (all ? '[' + names.join(',') + ']' : names[0]) + ';';
          } finally {
            doc.destroy();
          }
        } finally {
          library.destroy();
        }
      });
      queue = task.then(() => {}, () => {});
      return task;
    }
  };
}

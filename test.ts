import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { build as viteBuild, createServer } from 'vite';
import { build as astroBuild, dev } from 'astro';
import pdfPages from 'vite-plugin-pdf-pages';

async function document(width: number) {
  const pdf = await PDFDocument.create();
  pdf.addPage([width, 200]);
  pdf.addPage([200, 100]);
  return pdf.save();
}

test('Vite and Astro PDF imports', async t => {
  const root = await mkdtemp(join(process.cwd(), 'fixture-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const file = join(root, 'test.pdf');
  await writeFile(file, await document(100));
  const imports = `
    import pages from './test.pdf?pages';
    import page from './test.pdf?page=2&width=120';
    import original from './test.pdf?url';
  `;
  await writeFile(join(root, 'main.ts'), imports + 'console.log(pages, page, original)');
  await writeFile(join(root, 'index.html'), '<script type="module" src="/main.ts"></script>');
  const config = { root, logLevel: 'error' as const, plugins: [pdfPages({width: 100})] };
  await viteBuild({ ...config, build: { assetsInlineLimit: 0 } });
  const files = await readdir(join(root, 'dist/assets'));
  assert.equal(files.filter(f => f.endsWith('.webp')).length, 3);
  assert.equal(files.filter(f => f.endsWith('.pdf')).length, 1);
  const server = await createServer({ ...config, server: { middlewareMode: true, hmr: false } });
  try {
    const before = await server.transformRequest('/test.pdf?pages');
    assert.ok(before);
    assert.match(before.code, /webp/);
    await assert.rejects(server.transformRequest('/test.pdf?page=3'), /page must/);
    await assert.rejects(server.transformRequest('/test.pdf?page=0'), /page must/);
    await assert.rejects(server.transformRequest('/test.pdf?pages&width=0'), /width must/);
    await writeFile(file, await document(150));
    await new Promise(resolve => setTimeout(resolve, 500));
    const after = await server.transformRequest('/test.pdf?pages');
    assert.ok(after);
    assert.notEqual(after.code, before.code);
  } finally {
    await server.close();
  }
  await mkdir(join(root, 'src/pages'), {recursive:true});
  await writeFile(join(root, 'src/pages/index.astro'), `---
    import { Image } from 'astro:assets';
    ${imports.replaceAll('./test.pdf', '../../test.pdf')}
---
<p>{pages.length}:{pages[0].width}:{pages[0].height}:{page.width}:{page.height}</p>
<Image src={page} width={60} alt="preview" />
<a href={original}>PDF</a>`);
  const astro = { root, logLevel: 'error' as const,
    vite: { plugins: [pdfPages({width: 100})] } };
  const preview = await dev({ ...astro, server: { host: '127.0.0.1', port: 0 } });
  try {
    const response = await fetch('http://127.0.0.1:' + preview.address.port + '/');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /2:100:133:120:60/);
  } finally {
    await preview.stop();
  }
  await astroBuild(astro);
  const html = await readFile(join(root, 'dist/index.html'), 'utf8');
  assert.match(html, /2:100:133:120:60/);
  assert.match(html, /<img[^>]+width="60"/);
});

test('Astro serves a public PDF unchanged alongside rendered pages in dev and build', async t => {
  const root = await mkdtemp(join(process.cwd(), 'fixture-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const pdf = Buffer.from(await document(100));
  await mkdir(join(root, 'public/docs'), { recursive: true });
  await writeFile(join(root, 'public/docs/flyer.pdf'), pdf);
  await mkdir(join(root, 'src/pages'), { recursive: true });
  await writeFile(join(root, 'src/pages/index.astro'), `---
import pages from '../../public/docs/flyer.pdf?pages';
import back from '../../public/docs/flyer.pdf?page=2&width=120';
---
<p>{pages.length}:{pages[0].width}:{pages[0].height}:{back.width}:{back.height}</p>
<img src={pages[0].src} alt="front" />
<img src={back.src} alt="back" />
<a href="/docs/flyer.pdf" download>PDF</a>`);
  const astro = { root, logLevel: 'error' as const,
    vite: { plugins: [pdfPages({ width: 100 })] } };
  async function verify(read: (path: string) => Promise<Buffer>) {
    const html = (await read('/index.html')).toString();
    assert.match(html, /2:100:200:120:60/);
    assert.deepEqual(await read('/docs/flyer.pdf'), pdf);
    const images = Array.from(html.matchAll(/<img[^>]* src="([^"]+)"/g), match => match[1]);
    assert.equal(new Set(images).size, 2);
    for (const src of images) {
      assert.equal((await read(src)).toString('ascii', 8, 12), 'WEBP');
    }
  }
  const preview = await dev({ ...astro, server: { host: '127.0.0.1', port: 0 } });
  try {
    await verify(async path => {
      const response = await fetch('http://127.0.0.1:' + preview.address.port + (path === '/index.html' ? '/' : path));
      assert.equal(response.status, 200, path);
      return Buffer.from(await response.arrayBuffer());
    });
  } finally {
    await preview.stop();
  }
  await astroBuild(astro);
  await verify(path => readFile(join(root, 'dist', path)));
});

# vite-plugin-pdf-pages

Import local PDF pages as WebP assets in Vite 8 or as native image metadata
in Astro 7. PDFium and Sharp run in Node during development and builds.
No PDF viewer or renderer is shipped to the browser.

## Install

    npm install -D vite-plugin-pdf-pages

In astro.config.mjs:

```js
import { defineConfig } from 'astro/config';
import pdfPages from 'vite-plugin-pdf-pages';

export default defineConfig({
  vite: { plugins: [pdfPages({ width: 2048, quality: 90 })] }
});
```

For plain Vite, put pdfPages() directly in the plugins array of vite.config.js.

## Astro example

Keep the source file next to your component or elsewhere inside the project
root. For files outside public/, use ?url for the original file.

```astro
---
import { Image } from 'astro:assets';
import pages from './flyer.pdf?pages';
import original from './flyer.pdf?url';
---
{pages.map((page, i) => (
  <Image src={page} width={960} alt={`Flyer page ${i + 1}`} />
))}
<a href={original} download>Download PDF</a>
```

For a PDF in public/, import pages by the relative filesystem path and
link to the original by its public URL. For example, in src/pages/index.astro:

```astro
---
import pages from '../../public/docs/flyer.pdf?pages';
---
{pages.map((page, i) => <img src={page.src} alt={`Page ${i + 1}`} />)}
<a href="/docs/flyer.pdf" download>Download PDF</a>
```

## Select a page

```js
import cover from './book.pdf?page=1';
import detail from './book.pdf?page=2&width=4200&quality=92';
import thumbnails from './book.pdf?pages&width=320';
```

Page numbers start at 1. Plain Vite returns an asset URL for one page or
an array of URLs for all pages. Astro server components receive ImageMetadata
or ImageMetadata[] through Astro's normal image imports.

Width is in pixels (default 2048). Height follows the page aspect ratio.
WebP quality defaults to 90 (1–100). Each output is limited to 40 million
pixels and 16383 pixels per side. For long documents select individual pages.
Only process trusted local documents.

## TypeScript

For the exact ?pages suffix, add one of these references to src/env.d.ts:

```ts
/// <reference types="vite-plugin-pdf-pages/astro" />
```

Use vite-plugin-pdf-pages/client instead for plain Vite. TypeScript ambient
module patterns accept only one wildcard. Declare other query suffixes you
use explicitly, for example:

```ts
declare module '*.pdf?page=1' {
  const cover: import('astro').ImageMetadata;
  export default cover;
}
```

## Cache

Add .pdf-pages/ to .gitignore. The plugin stores intermediates in that
directory under the project root. Changing the PDF bytes, width or quality
selects a new cache entry. Remove the directory with the dev server stopped
to reclaim disk space or force a render after upgrading the renderer.

## Development

Run npm ci and npm test. The test command checks the TypeScript sources in strict mode, builds the ESM entry and declarations, then tests the compiled package. Tests generate their own PDF and exercise Vite and
Astro in development and production builds.

MIT

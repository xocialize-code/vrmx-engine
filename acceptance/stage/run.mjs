// Builds the stage page and runs it in headless Chromium on both backends, holding the GPU lock: what the checks that
// look at one character share (held.mjs). withStage({ who, files }, async ({ page, backend, still }) => …) serves
// `files` (a Map of name → bytes) as the page's characters and clips and calls back once per backend.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'vite';
import { acquireGpuLock, sayWaiting } from '../gpu-lock.mjs';

const here = import.meta.dirname, root = path.join(here, '../..'), out = path.join(here, '../build/stage');
export const RESULTS = path.join(here, '../results');

export async function withStage({ who, files, backends = ['webgpu', 'webgl'] }, fn) {
  await build({
    root: here, base: './', logLevel: 'warn',
    resolve: { alias: { '@vrmxa-core': path.join(root, '../vrmx-core/src') }, dedupe: ['three'] },
    build: { outDir: out, emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 8000 },
  });
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/files/')) { const b = files.get(p.slice(7)); if (b) res.writeHead(200).end(b); else res.writeHead(404).end(); return; }
    const file = path.join(out, p === '/' ? 'index.html' : p);
    if (!file.startsWith(out) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  await acquireGpuLock({ who, onWait: sayWaiting(who) });
  const pw = createRequire(path.join(root, 'spike-determinism/web/package.json'))('playwright-core');
  const exe = path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
  const browser = await pw.chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--enable-unsafe-webgpu'] });
  const results = {};
  try {
    for (const backend of backends) {
      const page = await browser.newPage({ viewport: { width: 960, height: 760 } }), errors = [], warnings = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); else if (m.type() === 'warning') warnings.push(m.text()); });
      await page.goto(`http://127.0.0.1:${server.address().port}/?renderer=${backend}`);
      await page.waitForFunction(() => /** @type {any} */ (window).READY === true, null, { timeout: 120000 });
      errors.push(...await page.evaluate(() => /** @type {any} */ (window).__errors));
      if (errors.length) throw new Error(`${backend}: ${errors.join('; ')}`);
      const still = async (name) => { const png = Buffer.from(await page.evaluate(() => /** @type {any} */ (window).stage.still()), 'base64'); if (name) fs.writeFileSync(path.join(RESULTS, name), png); return png; };
      results[backend] = { ...await fn({ page, backend, still }), errors, warnings: [...new Set(warnings)] };
      await page.close();
    }
  } finally { await browser.close(); server.close(); }
  return results;
}

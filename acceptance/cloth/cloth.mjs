// Live cloth (@vrmxg/cloth) replays exactly. The scenario (apps/playground/src/cloth-check.js: Mira, in a skirt made by
// VRMX Core's outfit builder, walks the sample cafe, slows down, is knocked over and gets up) in Node, then twice in
// headless Chromium through the built playground's ?mode=cloth over loopback. Every run must give the same hashes on every
// step, the same final world and the same restore from a world saved in mid-walk, and leave everything but the cloth as it
// is without it. Writes acceptance/results/cloth.json; exit 1 on a difference. Needs vrmx-core beside the repo and a built
// playground:
//   (cd apps/playground && npx vite build) && node acceptance/cloth/cloth.mjs [--node-only]
// then acceptance/cloth/cloth-wkwebview.sh for WebKit. The check draws nothing, but the page makes a renderer, so the
// browser part takes the GPU lock (acceptance/README.md, "Exactness").
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { installPortableMath } from '@vrmxg/dmath';
import { loadRapier, RAPIER_BUILD } from '@vrmxg/physics';
import { clothCheck, clothPerformed } from '../../apps/playground/src/cloth-check.js';
import { vrmxaCore, PATHS } from '../../engine/packages/character/test/fixtures.mjs';
import * as projectBehaviours from '../../content/sample/behaviours.js';
import { acquireGpuLock, sayWaiting } from '../gpu-lock.mjs';

const here = import.meta.dirname, content = path.join(here, '../../content/sample'), res = (f) => path.join(here, '../results', f);
installPortableMath();
const bytes = async (ref) => new Uint8Array(fs.readFileSync(path.join(content, ref)));
const behaviours = new Map(Object.entries(projectBehaviours).filter(([, v]) => typeof v === 'function'));
const beside = (p) => import(PATHS.core.replace(/index\.js$/, p));
const opts = { vrmxaCore: await vrmxaCore(), closet: await beside('closet/index.js'), behaviours, stubTextures: true };
const node = { runtime: 'node', version: process.version, ...(await clothCheck({ R: await loadRapier(), bytes, opts, outfit: await beside('outfit/index.js'), now: () => performance.now() })) };
const brief = ({ run, ...rest }) => rest;
console.log(JSON.stringify(brief(node), null, 1));

const chromium = [];
if (!process.argv.includes('--node-only')) {
  await acquireGpuLock({ who: 'acceptance/cloth/cloth.mjs', onWait: sayWaiting('acceptance/cloth/cloth.mjs') });
  const dist = path.join(here, '../../apps/playground/dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('build the playground first: (cd apps/playground && npx vite build)'); process.exit(2); }
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css' };
  const server = http.createServer((req, r) => {
    const p = new URL(req.url, 'http://x').pathname, file = path.join(dist, decodeURIComponent(p === '/' ? '/index.html' : p));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let pw;
  try { pw = createRequire(path.join(here, '../../spike-determinism/web/package.json'))('playwright-core'); } catch { pw = createRequire(path.join(here, '../../../../../spike-determinism/web/package.json'))('playwright-core'); } // a worktree has none of its own
  const exe = path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
  const browser = await pw.chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
  for (const load of [1, 2]) { // two fresh pages: the same both times
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }), errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`error: ${m.text()}`); });
    await page.goto(`http://127.0.0.1:${server.address().port}/?mode=cloth&renderer=webgl`);
    await page.waitForFunction(() => /** @type {any} */ (window).READY === true, null, { timeout: 600000, polling: 1000 });
    const { pageErrors, ...r } = await page.evaluate(() => { const w = /** @type {any} */ (window); return { ...w.__result, pageErrors: w.__errors }; });
    chromium.push({ runtime: 'chromium', load, version: browser.version(), ...r, errors: [...errors, ...(pageErrors ?? [])] });
    await page.close();
    console.log(JSON.stringify(brief(chromium.at(-1)), null, 1));
  }
  await browser.close(); server.close();
}

// the per-step run is compared whole here, and kept as a digest (every step's hashes aren't committed)
const digest = (run) => createHash('sha256').update(JSON.stringify(run)).digest('hex');
const same = chromium.every((r) => r.final === node.final && JSON.stringify(r.run) === JSON.stringify(node.run) && r.restored?.final === node.restored.final);
const pass = clothPerformed(node) && chromium.every((r) => clothPerformed(r) && !r.errors.length) && same;
const keep = ({ run, ...rest }) => ({ ...rest, runDigest: digest(run) });
fs.writeFileSync(res('cloth.json'), JSON.stringify({ check: 'live cloth (a walk, slow motion, a fall and getting up) replays exactly in Node and Chromium, is saved and restored in mid-walk, and changes nothing else', pass, same, rapier: RAPIER_BUILD, node: keep(node), chromium: chromium.map(keep) }, null, 1) + '\n');
console.log(pass ? 'PASS' : 'FAIL', same ? 'same hashes' : 'HASHES DIFFER');
process.exit(pass ? 0 : 1);

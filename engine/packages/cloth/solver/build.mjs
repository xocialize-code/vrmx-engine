#!/usr/bin/env node
// Compiles solver.c into src/solver.js: the WebAssembly as text inside a script, so that no app has to fetch or serve a
// file (the Mac shell's own scheme, a game build, Node).
//
//   node engine/packages/cloth/solver/build.mjs            write src/solver.js
//   node engine/packages/cloth/solver/build.mjs --check    exit 1 when it would come out different
//
// Needs a clang that compiles for wasm32 (Apple's does) and wasm-ld: LLVM's, or the one Rust brings (WASM_LD names it).
// Changing what comes out changes replay hashes, as changing @vrmxg/dmath does.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const here = import.meta.dirname, source = path.join(here, 'solver.c'), out = path.join(here, '../src/solver.js');

function linker() {
  if (process.env.WASM_LD) return process.env.WASM_LD;
  try { execFileSync('wasm-ld', ['--version'], { stdio: 'ignore' }); return 'wasm-ld'; } catch { /* not on the path */ }
  const chains = path.join(os.homedir(), '.rustup/toolchains');
  for (const chain of fs.existsSync(chains) ? fs.readdirSync(chains) : []) {
    const targets = path.join(chains, chain, 'lib/rustlib');
    for (const t of fs.existsSync(targets) ? fs.readdirSync(targets) : []) {
      const ld = path.join(targets, t, 'bin/gcc-ld/wasm-ld');
      if (fs.existsSync(ld)) return ld;
    }
  }
  throw new Error('no wasm-ld: install LLVM or Rust, or name one in WASM_LD');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cloth-'));
const object = path.join(tmp, 'solver.o'), wasm = path.join(tmp, 'solver.wasm');
execFileSync('clang', ['--target=wasm32', '-O3', '-msimd128', '-ffp-contract=off', '-fno-math-errno', '-nostdlib', '-ffreestanding', '-Wall', '-c', source, '-o', object], { stdio: 'inherit' });
execFileSync(linker(), ['--no-entry', '--strip-all', '--initial-memory=131072', '--max-memory=268435456', object, '-o', wasm], { stdio: 'inherit' });
const bytes = fs.readFileSync(wasm), sha = crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex');
fs.rmSync(tmp, { recursive: true });

const notice = fs.readFileSync(path.join(here, '../LICENCE-FASHIONCRAFT.txt'), 'utf8').trim().split('\n').map((l) => `//   ${l}`.trimEnd()).join('\n');
const text = `// Live cloth's solver, compiled from solver/solver.c by solver/build.mjs. Don't edit it: change the C file and build.
// It is modelled on the solver of FashionCraft, whose licence stays with it:
//
${notice}

/** The SHA-256 of the C file it was made from. */
export const SOURCE = '${sha}';

const TEXT = \`
${bytes.toString('base64').match(/.{1,120}/g).join('\n')}
\`;

/** @type {Promise<WebAssembly.Module> | null} */ let compiled = null;
/** The solver, compiled once. */
export function solverModule() {
  return (compiled ??= WebAssembly.compile(Uint8Array.from(atob(TEXT.replace(/\\n/g, '')), (c) => c.charCodeAt(0))));
}
`;
if (process.argv.includes('--check')) {
  if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== text) { console.error('src/solver.js is not what solver.c compiles to here'); process.exit(1); }
  console.log(`src/solver.js is up to date (${bytes.length} bytes)`);
} else {
  fs.writeFileSync(out, text);
  console.log(`src/solver.js: ${bytes.length} bytes of WebAssembly`);
}

#!/usr/bin/env node
// A scene as one file, from the command line (container.js, VRMX-S 0.1).
//
//   vrmxg-scene pack <scene.vrmxs> <out.vrmxs> [--root <folder>] [--name <name>] [--author <who>] [--license <url>] [--thumbnail <png>]
//       a project's scene and every file it uses into one file. --root: the project's folder, which its paths start
//       from (else the scene's own). The scene says itself who made it and what they allow (`meta`), or the options do
//   vrmxg-scene unpack <scene.vrmxs> <folder> [--name <name>] [--over]
//       one file into a project: its files under assets/, itself as <name>.vrmxs
//   … --core <folder>   vrmx-core, beside this repository unless told
// Exit 1 when it can't be done, with the reasons.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { packFile, unpackFile } from './container-node.js';

const args = process.argv.slice(2), flag = (/** @type {string} */ name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1] ?? ''; };
const root = flag('--root'), name = flag('--name'), author = flag('--author'), license = flag('--license'), picture = flag('--thumbnail');
const at = flag('--core') ?? path.resolve(import.meta.dirname, '../../../../../vrmx-core'), over = args.includes('--over'), [what, from, to] = args.filter((a) => !a.startsWith('--'));
if (!['pack', 'unpack'].includes(what) || !from || !to) { console.error('usage: vrmxg-scene pack <scene.vrmxs> <out.vrmxs> [--root <folder>] [--name …] [--author …] [--license …] [--thumbnail <png>] | unpack <scene.vrmxs> <folder> [--name …] [--over]'); process.exit(2); }
try {
  const part = (/** @type {string} */ f) => import(pathToFileURL(path.join(at, 'src', f)).href);
  if (!fs.existsSync(path.join(at, 'src/zip.js'))) throw new Error(`vrmx-core isn't at ${at}: name its folder with --core`);
  const core = { ...(await part('zip.js')), ...(await part('hash.js')) };
  if (what === 'pack') {
    const said = JSON.parse(fs.readFileSync(from, 'utf8')).meta ?? {}, meta = { ...said, ...(author ? { authors: [author] } : {}), ...(license ? { licenseUrl: license } : {}) };
    const r = await packFile(from, to, { core, ...(root ? { root } : {}), ...(picture ? { thumbnail: new Uint8Array(fs.readFileSync(picture)) } : {}), keys: { ...(name ? { name } : {}), ...(Object.keys(meta).length ? { meta } : {}) } });
    for (const s of r.said) console.log(s);
    console.log(`${to}: ${r.doc.nodes.length} nodes, ${r.doc.files.length} files, ${(r.bytes.length / 1e6).toFixed(1)} MB`);
  } else { const r = await unpackFile(from, to, { core, ...(name ? { name } : {}), over }); console.log(`${r.scene}: ${r.files} files, ${r.written} of them new`); }
} catch (e) { const x = /** @type {any} */ (e); for (const p of x.problems ?? [x.message]) console.error(p); process.exit(1); }

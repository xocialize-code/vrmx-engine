// The scene container on a disk (container.js): a project's scene into one file, and one file into a project. Node only.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { serialize } from './doc.js';
import { openScene, packScene, isContainer, SceneFileError } from './container.js';

/** Files by their path in a folder, never outside of it. @param {string} root @returns {(ref: string) => Uint8Array | null} */
export const reader = (root) => (ref) => { const at = path.resolve(root, ref), up = path.relative(root, at); if (up.startsWith('..') || path.isAbsolute(up)) return null; try { return new Uint8Array(fs.readFileSync(at)); } catch { return null; } };

/**
 * Pack a project's scene. `root` is the project's folder, which its paths start from: the scene's own folder unless told.
 * @param {string} file @param {string} out @param {{ core: any, root?: string, keys?: any, thumbnail?: Uint8Array }} o
 */
export async function packFile(file, out, { core, root = path.dirname(file), keys = {}, thumbnail }) {
  const bytes = new Uint8Array(fs.readFileSync(file)); if (isContainer(bytes)) throw new SceneFileError('packed', ['It is one file already.']);
  const r = await packScene(JSON.parse(new TextDecoder().decode(bytes)), { read: reader(root), core, keys, thumbnail, newId: randomUUID });
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, r.bytes); return r;
}

/**
 * Unpack a scene into a project: its files into `folder`/assets, itself as `folder`/<name>.vrmxs. A file that is there
 * already is left, since its name says what is in it; a scene of that name isn't overwritten unless `over` says so.
 * @param {string} file @param {string} folder @param {{ core: any, name?: string, over?: boolean }} o
 */
export async function unpackFile(file, folder, { core, name = path.basename(file, path.extname(file)), over = false }) {
  const { doc, files } = await openScene(new Uint8Array(fs.readFileSync(file)), core), scene = path.join(folder, `${name}.vrmxs`), used = [...files].filter(([ref]) => ref !== doc.thumbnail), rest = { ...doc };
  delete rest.files; delete rest.thumbnail;
  if (!over && fs.existsSync(scene)) throw new SceneFileError('there', [`${scene} is there already.`]);
  let written = 0; for (const [ref, data] of used) { const at = path.join(folder, ref); if (fs.existsSync(at)) continue; fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, data); written++; }
  fs.writeFileSync(scene, serialize(rest)); return { scene, files: used.length, written };
}

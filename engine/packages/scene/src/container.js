// A scene as one file (VRMX-S draft 0.1, vrmx-specification vrmx-s/VRMX-S.md): a ZIP with the scene document, vrmxs.json,
// first and every file it uses under assets/, whole and named by its content. For passing a scene on: to a person, to
// another app, into a library. A project keeps its scenes as documents whose refs are paths; both are called .vrmxs, and
// the first bytes tell which one it is (`isContainer`).
//
//   openScene(bytes, core)          → { doc, files, prefabs, resolve }: `resolve` is what the engine's services take
//   packScene(doc, { read, core })  → { bytes, doc, said }
//
// `core` is vrmxa-core's part of it, handed in as everywhere in the engine: { readZip, writeZip, sha256 }. Nothing here
// touches a disk, so a page and Node do the same; `container-node.js` and the command `vrmxg-scene` do that.
import { serialize } from './doc.js';

/** The files a scene may name, by extension. No scripts: a scene names behaviours, it doesn't carry them (VRMX-S §1). */
const KINDS = new Set(['glb', 'vrmxi', 'vrmxw', 'vrmxa', 'vrm', 'vrmxs', 'vrma', 'wav', 'mp3', 'm4a', 'ogg', 'png', 'jpg', 'jpeg', 'json']);
const DOCUMENTS = new Set(['vrmxs', 'json']);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const extOf = (/** @type {string} */ ref) => /\.([A-Za-z0-9]{1,8})$/.exec(ref)?.[1].toLowerCase() ?? '';
const text = (/** @type {Uint8Array} */ b) => new TextDecoder().decode(b), bytesOf = (/** @type {string} */ s) => new TextEncoder().encode(s);
const isObj = (/** @type {any} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** @typedef {{ name: string, data: Uint8Array }} Entry */
/** @typedef {{ readZip: (bytes: Uint8Array, o?: any) => Entry[], writeZip: (entries: Entry[]) => Uint8Array, sha256: (bytes: Uint8Array) => string | Promise<string> }} Core */

/** What is wrong with a scene's file, for the person who has it: `message` is a sentence, `problems` all of them. */
export class SceneFileError extends Error {
  /** @param {string} code @param {string[]} problems */
  constructor(code, problems) { super(problems[0] + (problems.length > 1 ? ` (and ${problems.length - 1} more)` : '')); this.name = 'SceneFileError'; this.code = code; this.problems = problems; }
}

/** Whether these are the bytes of a scene in its container; a project's scene is a JSON document. @param {Uint8Array} bytes */
export const isContainer = (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b;

/**
 * Open a scene's container. Every file in it is held to the list the scene gives, by size and SHA-256; one that differs
 * makes the whole scene one that is refused. What is inside the items is checked by whoever reads them.
 * @param {Uint8Array} bytes @param {Pick<Core, 'readZip' | 'sha256'>} core
 * @returns {Promise<{ doc: any, files: Map<string, Uint8Array>, prefabs: Map<string, any>, resolve: (ref: string) => Uint8Array }>}
 *   doc: the scene document, its refs the names of `files`; prefabs: the scenes placed in it, for `tree.instantiate(doc, { prefabs })`
 */
export async function openScene(bytes, { readZip, sha256 }) {
  if (!isContainer(bytes)) throw new SceneFileError(bytes[0] === 0x7b ? 'project' : 'other', [bytes[0] === 0x7b ? 'It is a scene of a project: a document whose files lie in the project\'s folder. Pack it into one file first.' : 'It is not a scene.']);
  /** @type {Entry[]} */ let entries;
  try { entries = readZip(bytes); } catch (e) { throw new SceneFileError('zip', [`It is damaged: ${/** @type {any} */ (e).message}`]); }
  if (entries[0]?.name !== 'vrmxs.json') throw new SceneFileError('other', ['It is not a scene: it doesn\'t begin with vrmxs.json.']);
  let doc; try { doc = JSON.parse(text(entries[0].data)); } catch (e) { throw new SceneFileError('document', [`Its scene can't be read: ${/** @type {any} */ (e).message}`]); }
  if (!isObj(doc) || doc.format !== 'vrmxs' || !Array.isArray(doc.nodes)) throw new SceneFileError('document', ['Its scene is no scene document.']);
  if (doc.version !== 1) throw new SceneFileError('version', [`It was made for a newer version (scene format ${doc.version}).`]);
  const files = new Map(entries.slice(1).map((e) => [e.name, e.data])), listed = new Map((Array.isArray(doc.files) ? doc.files : []).map((/** @type {any} */ f) => [f?.path, f])), problems = [];
  for (const name of files.keys()) if (!listed.has(name)) problems.push(`${name} is in the file and not in the scene's list.`);
  for (const [path, f] of listed) {
    const data = files.get(path);
    if (!data) problems.push(`${path} is missing.`);
    else if (data.length !== f.size || await sha256(data) !== f.sha256) problems.push(`${path} is not the file the scene was made with.`);
  }
  /** @type {Map<string, any>} */ const prefabs = new Map(), asked = [{ of: 'The scene', doc }];
  while (asked.length) {
    const { of, doc: d } = /** @type {{ of: string, doc: any }} */ (asked.pop());
    for (const a of Array.isArray(d.assets) ? d.assets : []) {
      const data = files.get(a?.ref);
      if (!data) { problems.push(`${of} uses ${a?.ref}, which isn't in the file.`); continue; }
      if (a.type !== 'vrmxs' || prefabs.has(a.ref)) continue;
      try { const inner = isContainer(data) ? null : JSON.parse(text(data)); if (!Array.isArray(inner?.nodes)) throw new Error('it is no scene document'); prefabs.set(a.ref, inner); asked.push({ of: a.ref, doc: inner }); } catch (e) { problems.push(`${a.ref}, a scene placed in it, can't be read: ${/** @type {any} */ (e).message}`); }
    }
  }
  if (problems.length) throw new SceneFileError('contents', problems);
  return { doc, files, prefabs, resolve: (ref) => { const b = files.get(ref); if (!b) throw new Error(`the scene has no file ${ref}`); return b; } };
}

/**
 * Pack a scene and everything it uses into one file.
 * @param {any} source the scene document; it is left as it is
 * @param {{ read: (ref: string) => Uint8Array | null | Promise<Uint8Array | null>, core: Pick<Core, 'writeZip' | 'sha256'>, keys?: any, thumbnail?: Uint8Array | null, newId?: () => string }} o
 *   read: a file of the project by its path, or null when there is none. keys: what the scene should say of itself (name,
 *   meta, generator, created …), over what it says already. thumbnail: a PNG for lists of scenes, in place of the one it names.
 *   newId: a UUID, for a scene whose id is none
 * @returns {Promise<{ bytes: Uint8Array, doc: any, said: string[] }>} doc: the document in the file; said: what was done to it, in sentences
 */
export async function packScene(source, { read, core: { writeZip, sha256 }, keys = {}, thumbnail = null, newId }) {
  /** @type {Map<string, Uint8Array>} */ const files = new Map();
  /** @type {Map<string, string>} */ const names = new Map();
  /** @type {string[]} */ const problems = [], /** @type {string[]} */ said = [];
  /** A file into the container → its name there, or null when the project has none. @param {string} ref @param {string[]} above @returns {Promise<string | null>} */
  async function take(ref, above) {
    const known = names.get(ref); if (known) return known;
    if (above.includes(ref)) { problems.push(`${ref} contains itself.`); return ref; }
    let data = await read(ref); if (!data) return null;
    const ext = extOf(ref);
    if (DOCUMENTS.has(ext)) {
      if (isContainer(data)) { problems.push(`${ref} is a packed scene: unpack it into the project before it is placed in another.`); return ref; }
      let inner; try { inner = JSON.parse(text(data)); } catch (e) { problems.push(`${ref} is not JSON: ${/** @type {any} */ (e).message}`); return ref; }
      const moved = await rewrite(inner, ref, [...above, ref]); data = bytesOf(ext === 'vrmxs' ? serialize(moved) : `${JSON.stringify(moved)}\n`);
    }
    const name = `assets/${(await sha256(data)).slice(0, 12)}.${ext}`;
    names.set(ref, name); files.set(name, data); return name;
  }
  /** A string that reads as a path to a file a scene may use: `clips/walk.vrma`, never a sentence or an address. @param {string} s */
  const isPath = (s) => s.length <= 512 && !/\s|:\/\/|^(data|blob):/.test(s) && KINDS.has(extOf(s));
  /** @param {any} v @param {string} by @param {string[]} above @returns {Promise<any>} */
  async function strings(v, by, above) {
    if (typeof v === 'string') { if (!isPath(v)) return v; const name = await take(v, above); if (name === null) problems.push(`${by} names ${v}, which isn't there.`); return name ?? v; }
    if (Array.isArray(v)) { const out = []; for (const x of v) out.push(await strings(x, by, above)); return out; }
    if (isObj(v)) { /** @type {any} */ const out = {}; for (const [k, x] of Object.entries(v)) out[k] = await strings(x, by, above); return out; }
    return v;
  }
  /** A document with the container's names in place of the project's paths. @param {any} d @param {string} at @param {string[]} above @returns {Promise<any>} */
  async function rewrite(d, at, above) {
    if (d?.format !== 'vrmxs') return strings(d, at || 'the scene', above);
    if (d.set !== undefined) problems.push(`${at || 'It'} films another scene: a film sequence stays in its project.`);
    const out = { ...d };
    if (d.assets) { out.assets = []; for (const a of d.assets) { const ref = await take(a.ref, above); if (ref === null) problems.push(`${a.ref} isn't there (the scene's "${a.id}").`); const own = { ...a, ref: ref ?? a.ref }; delete own.sha256; out.assets.push(own); } }
    if (d.nodes) { out.nodes = []; for (const n of d.nodes) { const m = { ...n }; for (const k of ['props', 'behaviours', 'overrides']) if (n[k] !== undefined) m[k] = await strings(n[k], `"${n.id}"`, above); out.nodes.push(m); } }
    for (const k of ['connections', 'settings']) if (d[k] !== undefined) out[k] = await strings(d[k], `its ${k}`, above);
    return out;
  }
  const { thumbnail: named, ...own } = source; delete own.files;
  const picture = thumbnail ?? (typeof named === 'string' ? await read(named) : null), doc = { ...(await rewrite(own, '', [])), ...keys };
  if (named && !picture) said.push(`Its picture for lists, ${named}, isn't there and was left out.`);
  if (!UUID.test(doc.id)) { if (!newId) problems.push(`Its id "${doc.id}" is no UUID, which a scene that is passed on needs.`); else { const id = newId(); said.push(`Its id was "${doc.id}" and is ${id} now.`); doc.name ??= doc.id; doc.id = id; } }
  doc.name ??= doc.nodes.find((/** @type {any} */ n) => !n.parent && n.name)?.name; doc.revision ??= 1;
  if (!doc.name) problems.push('It has no name.');
  if (!doc.meta?.authors?.length || !doc.meta.licenseUrl) problems.push('It doesn\'t say who made it and under which licence (meta: authors, licenseUrl).');
  if (problems.length) throw new SceneFileError('incomplete', [...new Set(problems)]);
  const list = [...files.keys()].sort(), entries = []; if (picture) { doc.thumbnail = 'thumbnail.png'; files.set(doc.thumbnail, picture); list.push(doc.thumbnail); } doc.files = [];
  for (const path of list) { const data = /** @type {Uint8Array} */ (files.get(path)); doc.files.push({ path, size: data.length, sha256: await sha256(data) }); entries.push({ name: path, data }); }
  return { bytes: writeZip([{ name: 'vrmxs.json', data: bytesOf(serialize(doc)) }, ...entries]), doc, said };
}

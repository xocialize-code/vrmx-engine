// Reading an item that lies in a world (VRMX-I §3, §4, on the item core): a .vrmxi, or a .vrmxw that carries a world
// form (VRMX-W §5.6). The container is read with vrmx-core's ZIP reader (injected, as the character library takes it:
// AB-D-0249); the file is checked first by the specification's checker when one is given (VRMX-I §13, VRMX-W §13).
// Without a checker the reader still refuses what it can't load: no manifest, another format or version, no model for
// the world.

export class ItemError extends Error {
  /** @param {string} where @param {Array<{ code: string, where?: string, message: string }>} problems */
  constructor(where, problems) {
    super(`${where}: refused (${problems.map((p) => `${p.code}${p.where ? ` at ${p.where}` : ''}: ${p.message}`).join('; ')})`);
    this.name = 'ItemError'; this.problems = problems;
  }
}

const decode = (b) => JSON.parse(new TextDecoder().decode(b));
const EMBEDDED = 'vrmxi.embedded';

/**
 * `manifest` is the file's as a world reads it: its `type` is what the item is in a world (a .vrmxi's, by default
 * `prop`; a .vrmxw's `world.type`, by default `pickup`, never its equip type). `wearable` is a .vrmxw's own file, which
 * taking puts into a closet byte for byte (VRMX-I §9); null for a .vrmxi.
 * @param {Uint8Array} bytes the .vrmxi or .vrmxw
 * @param {{ vrmxaCore: { readZip: Function }, check?: (bytes: Uint8Array) => Array<{ severity: string, code: string, where?: string, message: string }>, where?: string }} opts
 * @returns {{ manifest: any, model: Uint8Array, wearable: Uint8Array | null, thumbnail: Uint8Array | null, warnings: any[] }}
 */
export function readItem(bytes, { vrmxaCore, check, where = 'item' }) {
  const found = check ? check(bytes) : [];
  const errors = found.filter((p) => p.severity === 'error');
  if (errors.some((p) => p.code !== EMBEDDED)) throw new ItemError(where, errors);
  const warnings = found.filter((p) => p.severity !== 'error');
  if (!vrmxaCore?.readZip) throw new Error('reading an item needs vrmxaCore (its readZip)');
  let entries;
  try { entries = vrmxaCore.readZip(bytes); } catch (e) { throw new ItemError(where, (e.problems ?? [{ code: 'zip', message: e.message }])); }
  const byName = new Map(entries.map((e) => [e.name, e.data]));
  const fail = (code, message) => { throw new ItemError(where, [{ code, message }]); };
  const format = ['vrmxi', 'vrmxw'].find((f) => byName.has(`${f}.json`));
  if (!format) fail('manifest.missing', 'there is no vrmxi.json or vrmxw.json');
  const m = decode(byName.get(`${format}.json`));
  if (m.format !== format) fail('manifest.format', `format is ${JSON.stringify(m.format)}, not "${format}"`);
  if (m.version !== 1) fail('manifest.version', `version ${m.version}; this reader knows 1`);
  const worn = format === 'vrmxw';
  if (worn && !m.world) fail('vrmxw.world', 'it has no world form (VRMX-W §5.6), so it can be worn but not placed in a scene');
  const file = worn ? m.world.file : m.model?.file, model = byName.get(file);
  if (!model) fail(worn ? 'vrmxw.world' : 'vrmxi.model', `no model entry ${JSON.stringify(file)}`);
  const inside = entries.filter((e) => /\.vrmx[iw]$/i.test(e.name)).map((e) => e.name);
  if (inside.length) {
    // no item embeds another (I21). Draft 0.2's takeable pickup did: it is placed without its wearable (VRMX-I §10, I25)
    if (worn || m.takeable !== true) fail(EMBEDDED, `${inside.join(', ')} is an item inside an item`);
    delete m.takeable; delete m.wearable;
    warnings.push({ severity: 'warning', code: EMBEDDED, where: inside[0], message: 'a draft 0.2 pickup: the wearable inside it is ignored, so it can only be taken into the game\'s inventory. Give the .vrmxw a world form instead (VRMX-W §5.6)' });
  }
  return {
    manifest: { ...m, type: worn ? m.world.type ?? 'pickup' : m.type ?? 'prop' }, model, wearable: worn ? bytes : null,
    thumbnail: m.thumbnail ? byName.get(m.thumbnail) ?? null : null, warnings,
  };
}

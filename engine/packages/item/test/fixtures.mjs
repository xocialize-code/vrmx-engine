// The item fixtures and the checker the engine is tested against: vrmx-specification's own, beside the repository
// (fixtures-vrmxi/: VRMX-I and VRMX-W's world form). Its checker needs its one package: `npm ci` in its tools/check.
// Tests that need them skip without them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../../../vrmx-specification/', import.meta.url));
const has = (rel) => fs.existsSync(path.join(ROOT, rel));
const pointer = (rel) => fs.readFileSync(path.join(ROOT, rel)).subarray(0, 40).toString().startsWith('version https://git-lfs'); // a checkout without LFS
/** The specification's folder, or null when it, its item fixtures or its checker's package isn't there. */
export const SPEC = has('fixtures-vrmxi/items/sword-world.vrmxw') && !pointer('fixtures-vrmxi/items/sword-world.vrmxw') && has('tools/check/node_modules/@cfworker/json-schema/package.json') ? ROOT : null;
export const NEEDS = 'needs vrmx-specification beside this repository (its LFS files, and npm ci in its tools/check)';
export const fixture = (rel) => new Uint8Array(fs.readFileSync(path.join(ROOT, 'fixtures-vrmxi', rel)));
export const expected = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures-vrmxi/expected.json'), 'utf8'));

/** The specification's checker for items (VRMX-I §13, VRMX-W §13), as its CLI builds it. */
export async function specChecker() {
  const lib = path.join(ROOT, 'tools/check/lib');
  const { createChecker, specBinds } = await import(path.join(lib, 'check.js'));
  const { createGameItemChecker } = await import(path.join(lib, 'vrmxi.js'));
  const schemas = Object.fromEntries(fs.readdirSync(path.join(ROOT, 'schemas')).filter((f) => f.endsWith('.schema.json')).map((f) => [f, JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', f), 'utf8'))]));
  const bases = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/spec/bases.json'), 'utf8')).bases;
  const binds = has('assets/spec/spec.vrm') && !pointer('assets/spec/spec.vrm') ? specBinds(new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/spec/spec.vrm')))) : null;
  const items = createGameItemChecker({ schemas, itemChecker: createChecker({ schemas, bases, specBinds: binds }) });
  // a .vrmxw says so in its first entry's name (item core §2: the manifest comes first)
  return (b) => (new TextDecoder().decode(b.subarray(30, 40)) === 'vrmxw.json' ? items.checkWearable(b) : items.checkGameItem(b));
}

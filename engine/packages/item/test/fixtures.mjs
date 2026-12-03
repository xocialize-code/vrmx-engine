// The VRMXI fixtures and checker the engine is tested against: VRMX-I 0.2, frozen in vrmxi-0.2/ (copied from
// VRMXA_Specification at bde6964 on 2026-12-02; its README says what and why). The engine implements VRMX-I 0.2;
// vrmx-specification has moved to 0.3 (no takeable, no embedded wearables), and moving the engine there is AB-A-0370.
// Spec itself (spec.vrm) is read from vrmx-specification beside the repository; tests that need it skip without it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEV = fileURLToPath(new URL('../../../../../', import.meta.url));
/** VRMX-I 0.2's fixtures-vrmxi/, schemas/ and tools/check/lib/, as the specification laid them out. */
export const SPEC = fileURLToPath(new URL('./vrmxi-0.2/', import.meta.url));
/** spec.vrm's folder in vrmx-specification (byte-identical to VRMXA_Specification's). */
export const SPEC_ASSETS = path.join(DEV, 'vrmx-specification/assets/spec');
export const fixture = (rel) => new Uint8Array(fs.readFileSync(path.join(SPEC, 'fixtures-vrmxi', rel)));
export const expected = () => JSON.parse(fs.readFileSync(path.join(SPEC, 'fixtures-vrmxi/expected.json'), 'utf8'));

/** The specification's checker for game items (VRMXI §13), as its CLI builds it. */
export async function specChecker() {
  const lib = path.join(SPEC, 'tools/check/lib');
  const { createChecker, specBinds } = await import(path.join(lib, 'check.js'));
  const { createGameItemChecker } = await import(path.join(lib, 'vrmxi.js'));
  const schemas = Object.fromEntries(fs.readdirSync(path.join(SPEC, 'schemas')).filter((f) => f.endsWith('.schema.json')).map((f) => [f, JSON.parse(fs.readFileSync(path.join(SPEC, 'schemas', f), 'utf8'))]));
  const bases = JSON.parse(fs.readFileSync(path.join(SPEC, 'assets/spec/bases.json'), 'utf8')).bases;
  const specVrm = path.join(SPEC_ASSETS, 'spec.vrm');
  const bytes = fs.existsSync(specVrm) ? new Uint8Array(fs.readFileSync(specVrm)) : null;
  const binds = bytes && bytes.length > 1024 ? specBinds(bytes) : null;
  const items = createGameItemChecker({ schemas, itemChecker: createChecker({ schemas, bases, specBinds: binds }) });
  return (b) => items.checkGameItem(b);
}

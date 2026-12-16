// VRM colour binds on both backends (AB-A-0386): an expression that changes a material's colour, seen. Two characters:
// the specification's fixture character, whose `love` raises her blush (VRMX-A D45), and the same body with one custom
// expression per kind of colour bind on her face skin, written here. Each is drawn at weight 0, 0.5 and 1; the
// picture must change, and weight 0 again must draw the first picture exactly. `outlineColor` is drawn but not judged:
// three-vrm's outline material is a copy no bind names, so it shows on neither backend (upstream's, both backends alike).
//   node acceptance/stage/color-binds.mjs [--no-write]     needs vrmx-core and vrmx-specification beside the repository
import fs from 'node:fs';
import path from 'node:path';
import { core, SKIP } from '../../engine/packages/closet/test/world.mjs';
import { withStage, RESULTS } from './run.mjs';

if (SKIP) { console.error(SKIP); process.exit(2); }
/** kind → the colour it goes to, on the face skin (alpha last for `color`). */
const KINDS = { color: [0.3, 0.6, 1, 1], emissionColor: [0, 0.4, 0, 1], shadeColor: [0, 0, 1, 1], rimColor: [1, 0, 0, 1], matcapColor: [0, 1, 0, 1], outlineColor: [1, 0, 0, 1] };
const b = await core.readBundle(new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, '../../../vrmx-specification/fixtures/characters/full.vrmxa')))), avatar = b.entries.get('avatar.vrm');

/** The fixture's avatar.vrm with an expression for each kind, and on the face skin what each needs to show. */
function withKinds(glb) {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), len = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len))), rest = glb.subarray(20 + len);
  const material = json.materials.findIndex((m) => /Face_\d+_SKIN/.test(m.name)), mt = json.materials[material].extensions.VRMC_materials_mtoon;
  Object.assign(mt, { outlineWidthMode: 'worldCoordinates', outlineWidthFactor: 0.003, outlineLightingMixFactor: 0, parametricRimFresnelPowerFactor: 1, matcapFactor: [0, 0, 0], matcapTexture: { index: json.materials[material].pbrMetallicRoughness.baseColorTexture.index } });
  delete mt.outlineWidthMultiplyTexture; delete json.materials[material].emissiveTexture; // black or white ones would hide the colour
  json.materials[material].emissiveFactor = [0, 0, 0];
  const custom = (json.extensions.VRMC_vrm.expressions.custom ??= {});
  for (const [type, targetValue] of Object.entries(KINDS)) custom[`bind-${type}`] = { isBinary: false, overrideBlink: 'none', overrideLookAt: 'none', overrideMouth: 'none', materialColorBinds: [{ material, type, targetValue }] };
  const text = new TextEncoder().encode(JSON.stringify(json)), pad = (4 - (text.length % 4)) % 4;
  const out = new Uint8Array(20 + text.length + pad + rest.length), w = new DataView(out.buffer);
  out.set(glb.subarray(0, 20)); out.set(text, 20); out.fill(0x20, 20 + text.length, 20 + text.length + pad); out.set(rest, 20 + text.length + pad);
  w.setUint32(8, out.length, true); w.setUint32(12, text.length + pad, true);
  return out;
}
const files = new Map([['love.vrm', avatar], ['kinds.vrm', withKinds(avatar)]]);

const results = await withStage({ who: 'acceptance/stage/color-binds.mjs', files }, async ({ page }) => {
  const look = (ref, names) => page.evaluate(async ({ ref, names }) => {
    const s = window.stage, out = {};
    await s.load(ref);
    await s.step(2);
    s.aim({ bone: 'head', p: [0, 0.06, 0.75], offset: [0, 0.06, 0], fov: 30 });
    const draw = async (name, w) => { s.character.vrm.expressionManager.setValue(name, w); s.character.vrm.update(0); await s.still(); return s.last.rgba.slice(); };
    /** pixels that differ by more than 2 levels, and the mean change of each channel over them */
    const diff = (a, b) => { let n = 0; const d = [0, 0, 0]; for (let i = 0; i < a.length; i += 4) { const c = [b[i] - a[i], b[i + 1] - a[i + 1], b[i + 2] - a[i + 2]]; if (Math.max(...c.map(Math.abs)) > 2) { n++; c.forEach((v, k) => { d[k] += v; }); } } return { pixels: n, mean: d.map((v) => +(v / (n || 1)).toFixed(1)) }; };
    await s.still(); // a fresh host's first draw may differ (AB-T-0596)
    for (const name of names) {
      // the face shapes aside: only the colour is looked at
      const e = s.character.vrm.expressionManager.getExpression(name);
      for (const x of e.binds.filter((x) => x.primitives)) e.deleteBind(x);
      const a = await draw(name, 0), half = await draw(name, 0.5), full = await draw(name, 1), again = await draw(name, 0);
      out[name] = { half: diff(a, half), full: diff(a, full), back: diff(a, again).pixels };
    }
    return out;
  }, { ref, names });
  return { love: await look('love.vrm', ['love']), kinds: await look('kinds.vrm', Object.keys(KINDS).map((k) => `bind-${k}`)) };
});
for (const r of Object.values(results)) r.warnings = r.warnings.filter((w) => /bind/.test(w));
const good = (d) => d.full.pixels > 200 && d.half.pixels > 200 && d.back === 0;
const pass = Object.values(results).every((r) => !r.errors.length && !r.warnings.length && Object.entries({ ...r.love, ...r.kinds }).every(([k, d]) => k === 'bind-outlineColor' || good(d)));
if (!process.argv.includes('--no-write')) fs.writeFileSync(path.join(RESULTS, 'color-binds.json'), JSON.stringify({ check: 'VRM colour binds on WebGPU and WebGL: pixels changed at weight 0.5 and 1 (mean change per channel), and none at 0 again', pass, results }, null, 1) + '\n');
console.log(JSON.stringify(results), pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);

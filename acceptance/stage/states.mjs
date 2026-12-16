// Expression states drawn (VRMX-A §6.4, AB-A-0386), on both backends: the specification's fixture character in each of
// the seven states, her own eye states, a sculpted mouth with its patch of skin, her blush, and everything back again.
//   swap      the character's own eye textures, put on again through showState's path, draw the same picture exactly
//   back      after each state, letting go draws the first picture exactly
//   eyes, mouth, blush   each changes the picture where it should: around the eyes, around the mouth, on the cheeks
// `swap` proves only that swapping is neutral: the fixture's own baked eye pictures are synthetic and are not what its
// layers flatten to, nor what its avatar.vrm carries (reported on AB-A-0386).
//   node acceptance/stage/states.mjs [--no-write]     needs vrmx-core and vrmx-specification beside the repository
import fs from 'node:fs';
import path from 'node:path';
import { core, SKIP } from '../../engine/packages/closet/test/world.mjs';
import * as states from '../../../vrmx-core/src/states/index.js';
import { encodePng } from '../../../vrmx-core/src/edit/png.js';
import { materialPicture } from '../../../vrmx-core/src/layers/index.js';
import { withStage, RESULTS } from './run.mjs';

if (SKIP) { console.error(SKIP); process.exit(2); }
const read = (p) => new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, '../../..', p)));
const b = await core.readBundle(read('vrmx-specification/fixtures/characters/full.vrmxa'));
// a state whose eyes are what avatar.vrm already has, for `swap`
const eyes = structuredClone(b.docs.eyes), same = 'appearance/baked/check-same.png';
b.entries.set(same, encodePng(materialPicture(b.entries.get('avatar.vrm'), eyes.targets.iris.material)));
eyes.states.push({ name: 'same', kind: 'x-check.same', baked: { iris: same } });
await core.setDocument(b, 'eyes', eyes);
await states.setState(b, 'happy', { state: 'happy', eyes: 'same' });
// a lips patch that can't be missed: the fixture's own is faint
const pink = new Uint8ClampedArray(256 * 128 * 4); for (let i = 0; i < pink.length; i += 4) pink.set([230, 60, 110, 255], i);
const lips = 'appearance/baked/check-lips.png', mouth = structuredClone(b.docs.mouth);
b.entries.set(lips, encodePng({ width: 256, height: 128, data: pink }));
const of = { skin: await core.sha256(b.entries.get('appearance/skin/skin.json')), edits: await core.sha256(b.entries.get('appearance/edits.json')) };
mouth.states.push({ name: 'sculpt', offsets: structuredClone(mouth.states.find((s) => s.name === 'pout').offsets) }, { name: 'patch', baked: { lips, of } }, { name: 'stale', baked: { lips, of: { ...of, skin: '0'.repeat(64) } } });
// enough to see (the fixture's own offsets move three vertices by a hair): the mouth 4 mm down, fading out over 2 cm
{ const o = mouth.states.find((s) => s.name === 'sculpt').offsets, from = new DataView(b.entries.get(o.file).slice().buffer).getUint32(0, true);
  const { json, bin } = core.parseGlb(b.entries.get('avatar.vrm')), face = json.meshes.find((m) => json.accessors[m.primitives[0].attributes.POSITION].count === mouth.mesh.vertices);
  const P = core.readAccessor(json, bin, face.primitives[0].attributes.POSITION), near = [];
  const at = [0, P[from * 3 + 1], P[from * 3 + 2]];
  for (let i = 0; i < P.length / 3; i++) { const d = Math.hypot(...at.map((c, k) => P[i * 3 + k] - c)) / 0.02; if (d < 1) near.push([i, -0.004 * (1 - d * d) ** 2]); }
  const v = new DataView(new ArrayBuffer(near.length * 16)); near.forEach(([n, dy], i) => { v.setUint32(i * 16, n, true); v.setFloat32(i * 16 + 8, dy, true); });
  const bytes = new Uint8Array(v.buffer); o.count = near.length;
  o.file = `appearance/mouth/shapes/${(await core.sha256(bytes)).slice(0, 12)}.bin`; b.entries.set(o.file, bytes); }
await core.setDocument(b, 'mouth', mouth);
await states.setState(b, 'sad', { state: 'sad', mouth: 'patch' });
await states.setState(b, 'scared', { state: 'scared', mouth: 'stale' });
await states.setState(b, 'confused', { state: 'confused', eyes: 'default', mouth: 'sculpt' }); // the offsets alone
// an older file: no marked blush, the state's blush raised by the engine
const old = await core.readBundle(read('vrmx-core/fixtures/characters/full.vrmxa'));
await states.setState(old, 'love', { state: 'love', blush: 0.8 });
const files = new Map([['who.vrmxa', await core.writeBundle(b)], ['old.vrmxa', await core.writeBundle(old)]]);

const results = await withStage({ who: 'acceptance/stage/states.mjs', files }, async ({ page, backend, still }) => {
  const setup = (ref) => page.evaluate(async (ref) => {
    const s = window.stage;
    await s.load(ref); await s.step(2);
    s.aim({ bone: 'head', p: [0, 0.05, 0.75], offset: [0, 0.05, 0], fov: 30 });
    await s.still(); // a fresh host's first draw may differ (AB-T-0596)
    s.pose = async (state, o = {}) => { if (state) s.character.showState(state, { hold: true, ...o }); else s.character.showState(); s.character.applyState(); s.character.vrm.update(0); await s.still(); return s.last.rgba.slice(); };
    /** pixels that differ by more than 2 levels: how many, and the box they lie in */
    s.diff = (a, b) => { let n = 0; const box = [960, 720, 0, 0]; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 2) { n++; const p = i / 4, x = p % 960, y = (p - x) / 960; box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); } return n ? { pixels: n, box } : { pixels: 0 }; };
  }, ref);
  await setup('who.vrmxa');
  const out = await page.evaluate(async () => {
    const s = window.stage, r = {}, rest = await s.pose(null);
    const ch = s.character, show = ch.stateShower();
    // parts alone, the face shapes aside: the states' eyes, mouth and blush
    const parts = async (state, o) => { const f = show.showFace; show.showFace = () => {}; show.key = ''; const a = await s.pose(state, o); show.showFace = f; show.key = ''; return s.diff(rest, a); };
    r.swap = await parts('happy', { intensity: 0.6 });
    r.eyes = await parts('love', { intensity: 0.6 });
    r.squint = await parts('angry', { intensity: 0.3 });
    r.lips = await parts('sad', { intensity: 0.6 });
    r.stale = await parts('scared', { intensity: 0.6 });
    r.blush = await parts('love', { intensity: 0.5 });
    r.mouth = await parts('angry', { intensity: 0.6 });
    r.sculpted = await parts('confused', { intensity: 0.6 });
    const held = new Set(show.spare.material.map((m) => m.map));
    r.disposable = s.tree.detached.has(show.spare) && [...show.textures.values()].every((m) => [...m.values()].every((t) => held.has(t)));
    r.states = {}; r.back = {};
    for (const [state, intensity] of [['default', 1], ['happy', 1], ['angry', 0.6], ['angry', 1], ['sad', 1], ['confused', 1], ['love', 0.6], ['love', 1], ['scared', 1]]) {
      r.states[`${state} ${intensity}`] = s.diff(rest, await s.pose(state, { intensity })).pixels;
      r.back[`${state} ${intensity}`] = s.diff(rest, await s.pose(null)).pixels;
    }
    return r;
  });
  if (backend === 'webgpu') for (const [name, state, intensity] of [['rest', null], ['angry', 'angry', 1], ['confused', 'confused', 1], ['love', 'love', 0.6], ['love-high', 'love', 1]]) {
    await page.evaluate(async ([state, intensity]) => { await window.stage.pose(state, { intensity }); }, [state, intensity]);
    await still(`states-${name}.png`);
  }
  await setup('old.vrmxa');
  out.old = await page.evaluate(async () => { const s = window.stage, rest = await s.pose(null), show = s.character.stateShower(); show.showFace = () => {}; show.key = ''; return s.diff(rest, await s.pose('love', { intensity: 1 })); });
  return out;
});
const near = (d, x0, y0, x1, y1) => d.pixels > 100 && d.box[0] >= x0 && d.box[1] >= y0 && d.box[2] <= x1 && d.box[3] <= y1;
const checks = Object.fromEntries(Object.entries(results).map(([backend, r]) => [backend, {
  'own textures put on again draw the same': r.swap.pixels === 0, 'eyes change the eyes': near(r.eyes, 200, 200, 760, 520), 'a scaled state too': near(r.squint, 200, 200, 760, 520),
  'a lips patch shows on the skin': r.lips.pixels > 1000, 'one made over another skin is left out': r.stale.pixels === 0, 'blush at 0.5': r.blush.pixels > 200, 'an older file raises its blush': r.old.pixels > 200,
  'a mouth state shows': r.mouth.pixels > 50, 'a sculpted one shows, by the mouth only': near(r.sculpted, 300, 420, 660, 600), 'every state shows': Object.entries(r.states).every(([k, n]) => n > 100 || k.startsWith('default')),
  'the host can dispose its textures': r.disposable, 'and lets go exactly': Object.values(r.back).every((n) => n === 0), 'no errors': !r.errors.length,
}]));
const pass = Object.values(checks).every((c) => Object.values(c).every(Boolean));
if (!process.argv.includes('--no-write')) fs.writeFileSync(path.join(RESULTS, 'states.json'), JSON.stringify({ check: 'expression states drawn on WebGPU and WebGL: pixels changed from the character at rest', pass, checks, results }, null, 1) + '\n');
console.log(JSON.stringify({ checks, results }, null, 1), pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);

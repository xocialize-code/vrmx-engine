// A hand closes on what it holds (VRMX-W §8.2, AB-A-0415), seen: Mira, dressed, on the stage in the sample's idle, with a sword and
// a staff vrmx-core makes from parts and the specification's held-grip fixture, put on, stowed and taken off at run time
// by the closet service. Checks the fingers' turns on the bones that are drawn, on WebGPU and WebGL, and keeps the
// stills in acceptance/results/held-fingers-*.png (WebGPU's). Nothing else here is committed: the characters are made as it
// runs. Needs vrmx-core and vrmx-specification beside the repository.
//   node acceptance/stage/held.mjs
import fs from 'node:fs';
import path from 'node:path';
import { core, closetLib, sheet, heldLib, spec, META, FIXTURE_SWORD, TOP, ID, SKIP, garment } from '../../engine/packages/closet/test/world.mjs';
import { read } from '../../engine/packages/character/test/fixtures.mjs';
import { withStage, RESULTS } from './run.mjs';

if (SKIP) { console.error(SKIP); process.exit(2); }
const root = path.join(import.meta.dirname, '../..'), sample = path.join(root, 'content/sample');
const b = await core.readBundle(read('full')), meta = { ...META, name: 'Stage' };
await closetLib.takeOff(b, FIXTURE_SWORD, { redraw: false });
await closetLib.takeOff(b, TOP, { redraw: false });
for (const g of ['trousers', 'over']) { await closetLib.addItem(b, await garment(g), { spec }); await closetLib.putOn(b, ID[g], { redraw: false }); } // dressed for the stills
await closetLib.redrawAvatar(b, { spec });
const ids = {}, fingers = {};
const add = async (name, item) => {
  const id = item.manifest.id = `00000000-0000-4000-8000-0000000001${String(Object.keys(ids).length).padStart(2, '0')}`;
  await closetLib.addItem(b, await sheet.writeItem(item), { spec }); ids[name] = id; fingers[name] = item.manifest.attach.fingers;
};
await add('sword', (await heldLib.makeHeld(spec, heldLib.newHeld('knight'), { hand: 'right', meta })).item);
await add('left', (await heldLib.makeHeld(spec, heldLib.newHeld('rapier'), { hand: 'left', meta })).item);
await add('staff', (await heldLib.makeHeld(spec, heldLib.newHeld('moon'), { hand: 'right', meta })).item);
await add('fixture', await sheet.readItem(new Uint8Array(fs.readFileSync(path.join(root, '../vrmx-specification/fixtures/items/held-grip.vrmxw')))));
const files = new Map([['mira.vrmxa', await core.writeBundle(b)]]);
const anims = JSON.parse(fs.readFileSync(path.join(sample, 'animations.json'), 'utf8'));
files.set('animations.json', Buffer.from(JSON.stringify(anims)));
for (const c of anims.clips) files.set(c.file, fs.readFileSync(path.join(sample, c.file)));

const results = await withStage({ who: 'acceptance/stage/held.mjs', files }, async ({ page, backend, still }) => {
  const shoot = (name) => still(backend === 'webgpu' ? `held-fingers-${name}.png` : null);
  const act = (fn, arg) => page.evaluate(fn, arg);
  await act(() => window.stage.load('mira.vrmxa', { animations: 'animations.json' }));
  /** every finger of both hands, by the normalized bones the body is drawn from */
  const hands = () => act(() => { const h = window.stage.character.vrm.humanoid, out = {}; for (const k of Object.keys(h.humanBones)) if (/Thumb|Index|Middle|Ring|Little/.test(k)) out[k] = h.getNormalizedBoneNode(k).quaternion.toArray(); return out; });
  const aim = (bone, p) => act(({ bone, p }) => window.stage.aim({ bone, p, offset: [0, -0.05, 0], fov: 24 }), { bone, p });
  const same = (got, want = {}) => Object.entries(got).every(([k, q]) => q.every((v, i) => Math.abs(v - (want[k] ?? [0, 0, 0, 1])[i]) < 1e-9));
  const wear = (on, off) => act(async ({ on, off }) => { const s = window.stage; if (off) s.closet.unequip(s.character, off); if (on) s.closet.equip(s.character, on); await s.step(2); }, { on, off });
  const out = {};
  await act(() => window.stage.step(30));
  out.open = same(await hands()); await aim('rightHand', [-0.5, 0.1, 0.75]); await shoot('open');
  for (const [name, side] of [['sword', 'right'], ['staff', 'right'], ['left', 'left']]) {
    await wear(ids[name]);
    out[name] = same(await hands(), fingers[name]);
    await aim(`${side}Hand`, [side === 'right' ? -0.5 : 0.5, 0.1, 0.75]); await shoot(name);
    await wear(null, ids[name]);
    out[`${name} off`] = same(await hands());
  }
  await wear(ids.fixture);
  out.fixture = same(await hands(), fingers.fixture);
  await act(() => window.stage.aim({ point: [0, 1.05, 0], p: [-1.2, 1.3, 2.6], fov: 26 })); await shoot('fixture-held');
  await act(async (id) => { const s = window.stage; s.closet.setItemState(s.character, id, 'stowed'); await s.step(2); }, ids.fixture);
  out['fixture stowed'] = same(await hands());
  await act(() => window.stage.aim({ point: [0, 1.05, 0], p: [-1.2, 1.3, 2.6], fov: 26 })); await shoot('fixture-stowed');
  return { checks: out };
});
const pass = Object.values(results).every((r) => !r.errors.length && Object.values(r.checks).every(Boolean));
fs.writeFileSync(path.join(RESULTS, 'held-fingers.json'), JSON.stringify({ check: 'a hand closes on what it holds and opens when it is stowed or taken off (VRMX-W §8.2)', pass, results }, null, 1) + '\n');
console.log(JSON.stringify(results, null, 1), pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);

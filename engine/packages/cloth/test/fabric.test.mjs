// How stiff a garment says its fabric is (VRMX-W §5, extras.vrmxaCloth on its materials), and what the net makes of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { captureWorld } from '@vrmxg/snapshot';
import { fabricOf } from '../src/index.js';
import { fabricOfAll } from '../src/tube.js';
import * as W from './clothes.mjs';
import { PATHS } from '../../character/test/fixtures.mjs';

const SKIRT = 50, skip = W.SKIP;

test('several fabrics are one net: their mean, each by how much of it hangs', () => {
  // two squares of cloth, the second twice as wide
  const square = (x, wide) => ({ position: new Float32Array([x, 0, 0, x + wide, 0, 0, x + wide, -1, 0, x, -1, 0]), index: [0, 1, 2, 0, 2, 3], points: [0, 1, 2, 3] });
  const saying = (s) => () => s, of = (...g) => Math.log10(fabricOfAll(g).bend);
  const silk = { ...square(0, 1), stiffness: saying(0.05) }, leather = { ...square(1, 2), stiffness: saying(0.98) }, nothing = { ...square(0, 1), stiffness: saying(null) };
  assert.deepEqual(fabricOfAll([nothing, nothing]), fabricOf(), 'to the last bit');
  assert.ok(Math.abs(of(silk, leather) - (of(silk) + 2 * of(leather)) / 3) < 1e-9);
  assert.ok(Math.abs(of({ ...silk, points: [] }, leather) - of(leather)) < 1e-9, 'what lies on her has no say');
  assert.ok(of(silk) > of(nothing) && of(nothing) > of(leather), 'the stiffer, the less it gives');
});

/** The same skirt, its materials saying how stiff they are (undefined: as our outfit builder made it, which says nothing). */
async function skirtOf(stiffness) {
  const { parseGlb, buildGlb } = await import(PATHS.core.replace(/index\.js$/, 'glb.js')), { readItem, writeItem } = await import(PATHS.core);
  const item = await readItem(await W.clothes('skirt', SKIRT)), file = item.manifest.model.file, { json, bin } = parseGlb(item.entries.get(file));
  if (stiffness !== undefined) for (const m of json.materials) m.extras = { ...m.extras, vrmxaCloth: { stiffness } };
  item.entries.set(file, buildGlb(json, bin));
  return W.world(await W.mira({ closet: [await writeItem(item)], wear: [W.uuid(SKIRT)] }));
}

/** She turns a quarter in 0.4 s and stops: how far the hem swings past her, in degrees. */
function swing(w) {
  const mesh = W.meshOf(w, SKIRT), hips = w.mira.vrm.humanoid.getRawBoneNode('hips'), o = w.mira.object3d, c = new Vector3();
  w.tree.run(30);
  const angles = () => { hips.getWorldPosition(c); return W.pointsNow(mesh, 3).map((p) => [Math.atan2(p.x - c.x, p.z - c.z), p.y]); };
  const start = angles(), low = Math.min(...start.map((p) => p[1])) + 0.05, hem = start.map((p, i) => (p[1] < low ? i : -1)).filter((i) => i >= 0);
  let most = 0;
  for (let s = 1; s <= 90; s++) {
    const by = (Math.PI / 2) * Math.min(1, s / 24);
    o.rotation.y = by;
    o.updateWorldMatrix(true, true);
    w.cloth.afterNodes(1 / 60);
    if (s < 24) continue;
    const now = angles(), past = hem.map((i) => { const d = now[i][0] - start[i][0] - by; return d - 2 * Math.PI * Math.round(d / (2 * Math.PI)); }).sort((a, b) => a - b);
    most = Math.max(most, past[past.length >> 1]);
  }
  return (180 * most) / Math.PI;
}

test('a silk skirt swings farther than one of leather; one that says nothing, or cotton, moves as ever', { skip }, async () => {
  const [plain, cotton, silk, leather, wrong] = await Promise.all([undefined, 0.47, 0.05, 0.98, 'stiff'].map(skirtOf)), said = [silk, plain, leather].map(swing);
  assert.ok(said[0] > said[1] + 3 && said[1] > said[2] + 3, `silk ${said[0].toFixed(0)}°, nothing said ${said[1].toFixed(0)}°, leather ${said[2].toFixed(0)}°`);
  const again = await skirtOf(undefined);
  for (const w of [again, cotton, wrong]) w.tree.run(60);
  const at = (w) => captureWorld(w.tree).services.cloth;
  assert.deepEqual(at(cotton), at(again));
  assert.deepEqual(at(wrong), at(again), 'a word it can\'t read is no word');
});

// Live cloth on a character of the engine (step 2 of the plan): it replays, is saved and restored, is hung when it is put
// on or set down elsewhere, touches nothing else in the world, and leaves alone what isn't cloth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { captureWorld, restoreWorld, recordRun, recordRunAsync, compareRuns, worldHashes } from '@vrmxg/snapshot';
import { wantsCloth } from '../src/index.js';
import { between } from '../src/turns.js';
import * as W from './clothes.mjs';

const { pointsNow, meshOf, stretched } = W;

const skip = W.SKIP;
const SKIRT = 50, TOP = 56;
const skirt = skip ? null : await W.wearing(['tshirt', TOP], ['skirt', SKIRT]);
/** She walks from step 5, turns from step 80. */
const walk = (w) => (step) => {
  if (step === 5) w.dev.press('KeyW');
  if (step === 70) w.dev.release('KeyW');
  if (step === 80) w.dev.press('KeyD');
  if (step === 110) w.dev.release('KeyD');
};
const without = (run) => run.map(({ step, h }) => ({ step, h: Object.fromEntries(Object.entries(h).filter(([k]) => k !== 'service:cloth')) }));
const items = (w) => w.cloth.moving.get('mira')?.cloth.items ?? [];

test('only a scene that wants live cloth gets the service', () => {
  const doc = (props) => ({ nodes: [{ id: 'a', type: 'Character', props }] });
  assert.equal(wantsCloth(doc({})), false);
  assert.equal(wantsCloth(doc({}), new Map(), 'springs'), false);
  assert.equal(wantsCloth(doc({}), new Map(), 'live'), true);
  assert.equal(wantsCloth(doc({ cloth: 'live' })), true);
  assert.equal(wantsCloth(doc({ cloth: 'springs' }), new Map(), 'live'), false);
  assert.equal(wantsCloth({ nodes: [{ id: 'l', type: 'Light' }] }, new Map(), 'live'), false);
});

test('two runs of a walk are the same, and everything but the cloth is as in a world without it', { skip }, async () => {
  const plain = await W.world(skirt, { game: null }), a = await W.world(skirt), b = await W.world(skirt);
  const run = recordRun(a.tree, 130, { onStep: walk(a) });
  assert.equal(a.cloth.moving.size, 1);
  assert.deepEqual(items(a), [W.uuid(TOP), W.uuid(SKIRT)], 'the skirt, and the hem of the T-shirt over it');
  assert.equal(compareRuns(run, recordRun(b.tree, 130, { onStep: walk(b) })), null);
  assert.equal(compareRuns(recordRun(plain.tree, 130, { onStep: walk(plain) }), without(run)), null);
});

test('a world saved while she walks goes on the same: in a fresh world, and in the same one', { skip }, async () => {
  const a = await W.world(skirt), b = await W.world(skirt);
  recordRun(a.tree, 60, { onStep: walk(a) });
  const saved = captureWorld(a.tree), hashes = worldHashes(a.tree), on = recordRun(a.tree, 60, { onStep: walk(a) });
  restoreWorld(b.tree, saved);
  assert.deepEqual(captureWorld(b.tree).services.cloth, saved.services.cloth, 'captured again before a step, it is what was restored');
  b.cloth.blend(1); // a picture drawn before the next step
  assert.deepEqual(worldHashes(b.tree), hashes);
  b.dev.press('KeyW');
  assert.equal(compareRuns(on, recordRun(b.tree, 60, { onStep: walk(b) })), null);
  restoreWorld(b.tree, saved);
  b.dev.press('KeyW');
  assert.equal(compareRuns(on, recordRun(b.tree, 60, { onStep: walk(b) })), null, 'taken back and played again');
});

test('a world saved without cloth state hangs it on the next step', { skip }, async () => {
  const a = await W.world(skirt), old = await W.world(skirt, { game: null });
  recordRun(old.tree, 60, { onStep: walk(old) });
  restoreWorld(a.tree, captureWorld(old.tree));
  a.tree.step();
  assert.equal(a.cloth.moving.size, 1);
  assert.ok(stretched(meshOf(a, SKIRT)) < 1.6);
});

test('a skirt put on while she walks is hung on the step it lands, the same in every run', { skip }, async () => {
  const closet = await W.mira({ closet: [await W.clothes('skirt', SKIRT)] });
  const put = (w) => (step) => { walk(w)(step); if (step === 10) w.closet.equip(w.mira, W.uuid(SKIRT)); if (step === 90) w.closet.unequip?.(w.mira, W.uuid(SKIRT)); };
  const a = await W.world(closet), b = await W.world(closet);
  const run = await recordRunAsync(a.tree, 80, { onStep: put(a) });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(compareRuns(run, await recordRunAsync(b.tree, 80, { onStep: put(b) })), null);
  assert.ok(items(a).includes(W.uuid(SKIRT)));
  await recordRunAsync(a.tree, 80, { onStep: put(a) });
  if (a.closet.unequip) assert.equal(a.cloth.moving.size, 0, 'taken off again: nothing moves');
});

test('she may stand below 0, or be set down far away: the cloth stays with her', { skip }, async () => {
  const w = await W.world(skirt), mesh = meshOf(w, SKIRT);
  w.tree.run(30);
  const calm = stretched(mesh);
  for (const [x, y, z] of [[0, -2, 0], [40, -2, 3], [40, 6, 3]]) {
    // the floor of the closet's scene is at 0: she is held where she is put
    w.mira.object3d.position.set(x, y, z);
    w.tree.step();
    w.mira.object3d.position.set(x, y, z);
    w.mira.object3d.updateWorldMatrix(true, true);
    w.cloth.afterNodes(1 / 60);
    const s = stretched(mesh), low = Math.min(...pointsNow(mesh).map((p) => p.y));
    assert.ok(s < calm + 0.35, `at ${x}, ${y}, ${z}: threads ${s.toFixed(2)} times their length (${calm.toFixed(2)} standing)`);
    assert.ok(low > y + 0.3 && low < y + 0.7, `its hem hangs at her knees (${(low - y).toFixed(2)} m)`);
  }
});

/** How far the skirt's points are from her hips, and how much farther from there than in `last` the worst of them is (metres). */
function overHer(w, mesh, last = null) {
  const hips = w.mira.vrm.humanoid.getRawBoneNode('hips').getWorldPosition(new Vector3()), points = pointsNow(mesh, 5).map((p) => p.sub(hips));
  return { points, worst: last ? Math.max(...points.map((p, i) => p.distanceTo(last[i]))) : 0 };
}

test('she falls and falls: her skirt stays calm, and a world saved on the way down goes on the same', { skip }, async () => {
  const a = await W.world(skirt), b = await W.world(skirt), mesh = meshOf(a, SKIRT);
  a.tree.run(30);
  a.mira.placeAt(0, 5000, 0, 0);
  a.tree.run(480); // more than a metre a step, which would be a jump if she hadn't been as fast before
  const fell = a.mira.object3d.position.y;
  let { points } = overHer(a, mesh);
  for (let s = 0; s < 60; s++) {
    a.tree.step();
    const now = overHer(a, mesh, points);
    assert.ok(now.worst < 0.01, `a point of it moved ${(1000 * now.worst).toFixed(0)} mm against her in step ${s}`);
    points = now.points;
  }
  assert.ok(fell - a.mira.object3d.position.y > 60, 'she fell more than a metre a step');
  assert.ok(stretched(mesh) < 1.4, `threads ${stretched(mesh).toFixed(2)} times their length`);
  const saved = captureWorld(a.tree), on = recordRun(a.tree, 30);
  restoreWorld(b.tree, saved);
  assert.equal(compareRuns(on, recordRun(b.tree, 30)), null);
});

test('far from the middle of the world her skirt hangs as well, and nothing jerks on the way out', { skip }, async () => {
  // Which way its folds fall is chance: 1 m further on they fall as differently as 36 km away. So: its hem, its threads, its calm.
  for (const from of [20, 126, 36000]) { // set down there, and moved on; from 126 she passes the place where the solver's zero comes after her
    const w = await W.world(skirt), mesh = meshOf(w, SKIRT);
    w.tree.run(30);
    let points = null, worst = 0;
    for (let s = 0; s < 150; s++) {
      w.mira.object3d.position.set(from + 0.02 * s, 0, 0);
      w.mira.object3d.updateWorldMatrix(true, true);
      w.cloth.afterNodes(1 / 60);
      const now = overHer(w, mesh, points);
      if (s > 30) worst = Math.max(worst, now.worst);
      points = now.points;
    }
    assert.ok(worst < 0.03, `${from} m out a point moved ${(1000 * worst).toFixed(0)} mm against her in a step`);
    assert.ok(stretched(mesh) < 1.4, `${from} m out threads are ${stretched(mesh).toFixed(2)} times their length`);
    const low = Math.min(...pointsNow(mesh).map((p) => p.y));
    assert.ok(low > 0.3 && low < 0.7, `${from} m out its hem hangs at ${low.toFixed(2)} m`);
  }
});

test('she turns slow and stands still in time', { skip }, async () => {
  const w = await W.world(skirt), mesh = meshOf(w, SKIRT);
  w.dev.press('KeyW');
  w.tree.run(60);
  for (const scale of [0.5, 0.1, 0]) {
    w.mira.timeScale = scale;
    w.tree.run(40);
    assert.ok(stretched(mesh) < 2, `at ${scale}`);
  }
  const still = w.cloth.getState();
  w.tree.run(5);
  assert.deepEqual(w.cloth.getState(), still);
});

test('a character says for herself, and can go back to springs and to cloth again', { skip }, async () => {
  const own = await W.world(skirt, { game: 'springs', props: { cloth: 'live' } });
  own.tree.run(2);
  assert.equal(own.cloth.moving.size, 1);
  const mesh = meshOf(own, SKIRT), live = mesh.skeleton;
  own.mira.props.cloth = 'springs';
  own.tree.step();
  assert.equal(own.cloth.moving.size, 0);
  assert.notEqual(mesh.skeleton, live);
  assert.ok(stretched(mesh) < 1.6);
  own.mira.props.cloth = 'live';
  own.tree.step();
  assert.equal(mesh.skeleton, live);
  const not = await W.world(skirt, { game: 'live', props: { cloth: 'springs' } });
  not.tree.run(2);
  assert.equal(not.cloth.moving.size, 0);
});

test('a character drawn at another size keeps her springs', { skip }, async () => {
  const w = await W.world(skirt);
  w.tree.run(2);
  assert.equal(w.cloth.moving.size, 1);
  w.mira.object3d.scale.setScalar(1.5);
  w.tree.step();
  assert.equal(w.cloth.moving.size, 0);
});

test('knocked down, she lies in her skirt', { skip }, async () => {
  const w = await W.world(skirt), mesh = meshOf(w, SKIRT);
  w.tree.run(20);
  w.tree.call(w.mira, 'knockDown', { impulse: [0, 0, 60], getUp: true });
  let most = 0;
  for (let i = 0; i < 90; i++) { w.tree.step(); if (i % 10 === 9) most = Math.max(most, stretched(mesh)); }
  assert.ok(most < 3, `threads at most ${most.toFixed(2)} times their length`);
  const hips = w.mira.vrm.humanoid.getRawBoneNode('hips').getWorldPosition(new Vector3()), far = Math.max(...pointsNow(mesh).map((p) => p.distanceTo(hips)));
  assert.ok(far < 0.9, `all of it is with her (${far.toFixed(2)} m)`);
});

test('a picture between two steps shows the cloth between them, and the step doesn\'t notice', { skip }, async () => {
  const w = await W.world(skirt), mesh = meshOf(w, SKIRT);
  w.dev.press('KeyW');
  w.tree.run(59);
  // her bones stay as they are after step 60: only the points that hang on anchors alone count
  const g = mesh.geometry.attributes, own = mesh.skeleton.own, free = [];
  for (let i = 0; i < g.position.count; i++) if ([0, 1, 2, 3].every((c) => !g.skinWeight.getComponent(i, c) || g.skinIndex.getComponent(i, c) >= own)) free.push(i);
  const from = pointsNow(mesh);
  w.tree.step();
  const state = worldHashes(w.tree), to = pointsNow(mesh), of = (list) => free.map((i) => list[i]);
  w.cloth.blend(0.5);
  const half = of(pointsNow(mesh)), a = of(from), b = of(to);
  assert.ok(half.every((p, i) => p.distanceTo(a[i].clone().lerp(b[i], 0.5)) < 0.002), 'half way');
  w.cloth.blend(0);
  assert.ok(of(pointsNow(mesh)).every((p, i) => p.distanceTo(a[i]) < 1e-5), 'at 0 the step before');
  w.cloth.blend(1);
  assert.ok(of(pointsNow(mesh)).every((p, i) => p.distanceTo(b[i]) < 1e-9), 'at 1 this step');
  assert.deepEqual(worldHashes(w.tree), state);
});

test('a world let go: the garments have their own look back, and what was made for the cloth is freed', { skip }, async () => {
  const w = await W.world(skirt), mesh = meshOf(w, SKIRT), own = { geometry: mesh.geometry, skeleton: mesh.skeleton };
  w.tree.run(5);
  const live = mesh.geometry;
  assert.notEqual(live, own.geometry);
  assert.equal(live.attributes.position, own.geometry.attributes.position, 'the same points, not a copy');
  let freed = false;
  live.addEventListener('dispose', () => { freed = true; });
  w.cloth.dispose();
  assert.ok(freed && mesh.geometry === own.geometry && mesh.skeleton === own.skeleton);
});

test('between two turns, the short way round', () => {
  const turned = (a) => Float32Array.of(Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1), out = new Float32Array(16);
  between(turned(3), turned(-3), new Float32Array(3), 0.5, out);
  assert.ok(Math.abs(out[0] + 1) < 1e-6 && Math.abs(out[8]) < 1e-6, 'half way from 172 to 188 degrees is 180');
});

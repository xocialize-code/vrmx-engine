// Both hands on one thing (VRMX-A §8.4 `bothHands`, both-hands.js): the thing hangs on one hand, and the other one keeps
// the place on it that the clip gives it, on a body of any size; it lets go as such a clip gives way to others.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree } from '@vrmxg/core';
import { installCharacters, parseVRM } from '@vrmxg/character';
import { available, sized, vrmxaCore, testAnimations, makeClip } from './fixtures.mjs';

installPortableMath();
const OK = available('spec', 'core', 'coreAnim');
const SKIP = OK ? false : 'needs vrmx-specification/assets/spec/spec.vrm and vrmx-core beside this repository';
const core = OK ? await vrmxaCore() : null;

/** Spec's own skeleton, for a clip made on her: { bone: its place from its parent's }. */
const REST = OK ? Object.fromEntries(Object.entries((await parseVRM(sized(1), { stubTextures: true })).humanoid.normalizedRestPose).filter(([, v]) => v.position).map(([b, v]) => [b, [...v.position]])) : null;
const HANDS = [[0.25, 0.1, 0, 0.963], [0, 0.2, 0.15, 0.968]].map((q) => { const n = Math.hypot(...q); return q.map((v) => v / n); });
/** The test clips and `hold`, made on Spec: both forearms out in front, as round a long hilt. `hand`: which hand has the thing, or null when the clip doesn't say. */
async function holding(hand) {
  const { doc, clips } = await testAnimations(core, { actions: true });
  const bytes = makeClip(core, 'hold', { seconds: 2, carry: 1, rest: REST, hands: HANDS }), sha = await core.sha256(bytes);
  clips.set(sha, bytes);
  doc.clips.push({ sha256: sha, file: 'hold.vrma', name: 'hold', duration: 2, loops: true, rootMotion: 'inPlace', tracks: ['humanoid'], ...(hand ? { bothHands: hand } : {}) });
  doc.sets.push({ id: 'hold', name: 'Hold', default: false, priority: 5, requires: ['held:longsword'], slots: { idle: [{ clip: sha, weight: 1, blendIn: 0.25 }] } });
  return { doc, clips, sha };
}
/** Someone `size` times as large as Spec. gap(): from one wrist to the other, as the holding hand sees it (m). */
async function setup(size, hand = 'rightHand') {
  const tree = new SceneTree({ registry: m0Registry(), seed: 1 }), anims = await holding(hand);
  const lib = installCharacters(tree, { resolve: () => sized(size), vrmxaCore: core, stubTextures: true });
  lib.setAnimations('spec.vrm', anims);
  const doc = { format: 'vrmxs', version: 1, id: 'hands', assets: [{ id: 'spec', type: 'vrm', ref: 'spec.vrm' }], nodes: [{ id: 'mira', type: 'Character', asset: 'spec' }] };
  await lib.prepare(doc);
  tree.instantiate(doc);
  const mira = /** @type {any} */ (tree.find('mira')), node = (b) => mira.vrm.humanoid.getNormalizedBoneNode(b);
  const gap = (from = 'rightHand', to = 'leftHand') => { node(from).updateWorldMatrix(true, false); const q = node(from).getWorldQuaternion(mira.object3d.quaternion.clone()).invert(); return node(to).getWorldPosition(new Vector3()).sub(node(from).getWorldPosition(new Vector3())).applyQuaternion(q); };
  const turn = (from = 'rightHand', to = 'leftHand') => { node(from).updateWorldMatrix(true, false); node(to).updateWorldMatrix(true, false); const q = () => mira.object3d.quaternion.clone(); return node(from).getWorldQuaternion(q()).invert().multiply(node(to).getWorldQuaternion(q())); };
  return { tree, mira, gap, turn, node, sha: anims.sha };
}
const off = (a, b) => a.distanceTo(b);

test('the other hand keeps its place on what the first one holds, on a body of any size', { skip: SKIP }, async () => {
  for (const hand of ['rightHand', 'leftHand']) {
    const other = hand === 'rightHand' ? 'leftHand' : 'rightHand', on = await setup(1, null);
    on.mira.setEquippedTags(['held:longsword']); on.tree.run(60);
    const place = on.gap(hand, other), turned = on.turn(hand, other);
    for (const size of [0.8, 0.9, 1, 1.15]) {
      const w = await setup(size, hand), without = await setup(size, null);
      for (const x of [w, without]) { x.mira.setEquippedTags(['held:longsword']); x.tree.run(60); }
      assert.ok(off(w.gap(hand, other), place) < 1e-3, `${hand}, size ${size}: the other hand is where the clip has it (${(off(w.gap(hand, other), place) * 100).toFixed(2)} cm off)`);
      assert.ok(w.turn(hand, other).angleTo(turned) < 1e-3, `${hand}, size ${size}: and turned as the clip has it`);
      if (size !== 1) assert.ok(off(without.gap(hand, other), place) > 0.02, `size ${size}: a clip that doesn't say so is left alone`);
      else assert.ok(off(w.gap(hand, other), without.gap(hand, other)) < 1e-5, 'on the figure it was made on it changes nothing');
    }
  }
});

test('the other hand takes hold and lets go as the clip comes and goes, also on a layer, and a reach takes it away', { skip: SKIP }, async () => {
  const w = await setup(1.15), free = await setup(1.15, null), place = (await (async () => { const x = await setup(1); x.mira.setEquippedTags(['held:longsword']); x.tree.run(60); return x.gap(); })());
  const both = (f) => { f(w); f(free); };
  // a layer over the arms: no more pull than the layer has weight, all of it when it is in, none when it is gone
  both((x) => x.mira.playLayer({ layer: 'arms', clip: x.sha, fade: 0.5 }));
  let last = 0;
  for (let i = 0; i < 40; i++) { both((x) => x.tree.step()); const by = off(w.gap(), free.gap()); assert.ok(Math.abs(by - last) < 0.02, `step ${i}: the hand never jumps (${by.toFixed(3)} after ${last.toFixed(3)})`); last = by; }
  const SWAY = 0.006; // the clip's forearms give a little at the elbows over its loop, and the other hand's place with them
  assert.ok(off(w.gap(), place) < SWAY, 'in: the hand is on it');
  both((x) => x.mira.stopLayer({ layer: 'arms', fade: 0.5 })); both((x) => x.tree.run(60));
  assert.ok(off(w.gap(), free.gap()) < 1e-9, 'gone: as if it had never been');
  // the clip in the body's own animation, a layer without it on top
  both((x) => x.mira.setEquippedTags(['held:longsword'])); both((x) => x.tree.run(60));
  assert.ok(off(w.gap(), place) < SWAY);
  both((x) => x.mira.playLayer({ layer: 'arms', slot: 'talk', fade: 0 })); both((x) => x.tree.run(5));
  assert.ok(off(w.gap(), free.gap()) < 1e-9, 'under a layer that moves the arms otherwise it has let go');
  both((x) => x.mira.stopLayer({ layer: 'arms', fade: 0 })); both((x) => x.tree.run(5));
  // a reach with the other hand goes where it reaches
  const point = [0.3, 1.3, 0.3];
  w.mira.reach({ hand: 'left', point, seconds: 2, blend: 0.1 }); w.tree.run(60);
  assert.ok(off(w.node('leftHand').getWorldPosition(new Vector3()), new Vector3(...point)) < 0.01, 'the reaching hand is where it reaches');
  w.tree.run(90);
  assert.ok(off(w.gap(), place) < SWAY, 'and comes back');
});

test('a run with both hands on something is the same twice', { skip: SKIP }, async () => {
  const play = async () => { const w = await setup(1.15), out = []; for (let i = 0; i < 90; i++) { if (i === 10) w.mira.setEquippedTags(['held:longsword']); if (i === 60) w.mira.setEquippedTags([]); w.tree.step(); out.push(w.gap().toArray()); } return out; };
  assert.deepEqual(await play(), await play());
});

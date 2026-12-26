// Sitting and standing for bodies of any size (VRMX-I §8.2, seat.js): the hips over the seat's point and the body on the
// seat, whatever the clip does with the hips; feet on the ground, or hanging where the legs are too short; standing, the
// soles on the ground although the controller keeps its capsule a little above it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, Vector3 } from 'three';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree } from '@vrmxg/core';
import { loadRapier, installPhysics } from '@vrmxg/physics';
import { installCharacters } from '@vrmxg/character';
import { fleshUnderHips } from '../src/seat.js';
import { available, sized, vrmxaCore, testAnimations, makeClip } from './fixtures.mjs';

installPortableMath();
const OK = available('spec', 'core', 'coreAnim');
const SKIP = OK ? false : 'needs vrmx-specification/assets/spec/spec.vrm and vrmx-core beside this repository';
const R = OK ? await loadRapier() : null;
const core = OK ? await vrmxaCore() : null;

/** Sitting clips whose hips go 27 cm behind the character's origin, as those of the starter set do. */
async function sittingBack() {
  const { doc, clips } = await testAnimations(core, { actions: true });
  for (const [slot, o] of [['sit', { seconds: 0.8, sit: 0, sitTo: 1, back: 0.27 }], ['sitIdle', { seconds: 2, sit: 1, back: 0.27 }]]) {
    const bytes = makeClip(core, `${slot}-back`, o), sha = await core.sha256(bytes), old = doc.sets[0].slots[slot][0].clip;
    clips.set(sha, bytes);
    doc.clips.push({ ...doc.clips.find((c) => c.sha256 === old), sha256: sha, name: `${slot}-back` });
    doc.sets[0].slots[slot] = [{ ...doc.sets[0].slots[slot][0], clip: sha }];
  }
  return { doc, clips };
}
const plain = OK ? await testAnimations(core, { actions: true }) : null, back = OK ? await sittingBack() : null;

const SEAT = 0.48;
/** Someone `size` times as large as Spec at the origin, and a chair at x = 2 whose point is 48 cm up and faces `turn`. */
async function setup(size, { anims = plain, turn = 0, more = [] } = {}) {
  const tree = new SceneTree({ registry: m0Registry(), seed: 1 });
  installPhysics(tree, R);
  const lib = installCharacters(tree, { resolve: () => sized(size), vrmxaCore: core, stubTextures: true });
  lib.setAnimations('spec.vrm', anims);
  const doc = {
    format: 'vrmxs', version: 1, id: 'seat', assets: [{ id: 'spec', type: 'vrm', ref: 'spec.vrm' }],
    nodes: [
      { id: 'floor', type: 'Collider', transform: { p: [0, -0.1, 0] }, props: { shape: 'box', size: [20, 0.2, 20] } },
      { id: 'chair', type: 'Collider', transform: { p: [2, SEAT / 2 - 0.0125, 0] }, props: { shape: 'box', size: [0.4, SEAT - 0.025, 0.4] } },
      { id: 'mira', type: 'Character', asset: 'spec' }, ...more,
    ],
  };
  await lib.prepare(doc);
  tree.instantiate(doc);
  const mira = /** @type {any} */ (tree.find('mira')), chair = /** @type {any} */ (tree.find('chair')), node = new Object3D();
  node.position.set(0, SEAT / 2 + 0.0125, 0); node.rotation.y = turn;
  chair.object3d.add(node);
  chair.seatPoints = () => [{ node }]; chair.itemTags = () => [];
  const at = (bone) => mira.vrm.humanoid.getRawBoneNode(bone).getWorldPosition(new Vector3());
  const ankle = at('leftFoot').y - mira.vrm.scene.getWorldPosition(new Vector3()).y; // in the rest pose
  const point = () => { node.updateWorldMatrix(true, false); return node.getWorldPosition(new Vector3()); };
  return { tree, mira, chair, at, point, soles: () => ['leftFoot', 'rightFoot'].map((b) => at(b).y - ankle) };
}
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a.toFixed(4)}, not ${b.toFixed(4)} ± ${by}`);

test('standing, the soles are on the ground whatever the size; the controller still keeps its capsule off it', { skip: SKIP }, async () => {
  for (const size of [0.8, 1, 1.15]) {
    const w = await setup(size);
    w.tree.run(60);
    near(w.mira.object3d.position.y, w.mira.kcc.above, 1e-3, `size ${size}: the node, as high as the controller keeps it`);
    for (const y of w.soles()) near(y, 0, 0.012, `size ${size}: a sole`); // the idle clip swings the legs a little
  }
});

test('seated, the hips are over the point and the body on the seat, for any size, clip and way the seat faces', { skip: SKIP }, async () => {
  for (const [size, anims, turn] of /** @type {[number, any, number][]} */ ([[0.8, plain, 0], [1, plain, 0], [1.15, plain, 0], [0.8, back, 0], [1, back, 2.1], [1.15, back, -Math.PI / 2]])) {
    const w = await setup(size, { anims, turn }), standing = w.at('hips').y - w.mira.vrm.scene.position.y;
    w.mira.sitOn(w.chair, 0);
    w.tree.run(150);
    const h = w.at('hips'), p = w.point(), what = `size ${size}${anims === back ? ', hips behind' : ''}, turned ${turn.toFixed(1)}`;
    near(Math.hypot(h.x - p.x, h.z - p.z), 0, 1e-3, `${what}: the hips beside the point`);
    near(h.y - fleshUnderHips(standing), p.y - 0.025, 1e-3, `${what}: the underside of the body`);
  }
});

test('seated, long legs have their feet on the ground and the knees up; short ones hang, and those nearly there reach it', { skip: SKIP }, async () => {
  const knees = {};
  for (const [size, sole] of /** @type {[number, number | null][]} */ ([[0.8, null], [1, 0], [1.03, 0], [1.15, 0], [1.3, 0]])) {
    const w = await setup(size, { anims: back });
    w.mira.sitOn(w.chair, 0);
    w.tree.run(150);
    knees[size] = w.at('leftLowerLeg').y - w.at('hips').y;
    if (sole === null) for (const y of w.soles()) assert.ok(y > 0.04 && y < 0.15, `size ${size}: the feet hang (${y.toFixed(3)})`);
    else for (const y of w.soles()) near(y, sole, 2e-3, `size ${size}: a sole on the ground`);
    // the ankles have come up under the feet, and the feet are as level as the clip has them
    const f = w.mira.vrm.humanoid.getNormalizedBoneNode('leftFoot'), q = f.getWorldQuaternion(w.mira.object3d.quaternion.clone());
    near(Math.abs(q.x) + Math.abs(q.z), 0, 0.02, `size ${size}: the foot is level`);
  }
  assert.ok(knees[1.3] > knees[1] + 0.03, 'the longer legs have their knees higher over the hips');
});

test('seated at a table, a foot whose place is taken stands at the height of the other; a footrest is stood on', { skip: SKIP }, async () => {
  const leg = { id: 'table-leg', type: 'Collider', transform: { p: [2.075, 0.35, 0.36] }, props: { shape: 'box', size: [0.08, 0.7, 0.3] } };
  const w = await setup(1.15, { anims: back, more: [leg] });
  w.mira.sitOn(w.chair, 0); w.tree.run(150);
  assert.ok(w.mira.ctrl.feet[0] > 0.02, 'both feet are lifted');
  for (const y of w.soles()) near(y, 0, 2e-3, 'a sole');
  const rest = await setup(1, { anims: back, more: [{ id: 'footrest', type: 'Collider', transform: { p: [2, 0.05, 0.4] }, props: { shape: 'box', size: [0.6, 0.1, 0.3] } }] });
  rest.mira.sitOn(rest.chair, 0); rest.tree.run(150);
  for (const y of rest.soles()) near(y, 0.1, 2e-3, 'a sole on the footrest');
});

test('a run that sits and gets up is the same twice, and from a snapshot taken while seated', { skip: SKIP }, async () => {
  const play = async (cut = null) => {
    const w = await setup(1.15, { anims: back }), out = [];
    let snap = null;
    for (let i = 0; i < 260; i++) {
      if (i === 20) w.mira.sitOn(w.chair, 0);
      if (i === 180) w.mira.standUp();
      w.tree.step();
      if (i === 90) snap = structuredClone(w.mira.getState());
      if (cut !== null && i === cut) { w.mira.setState(structuredClone(snap)); i = 90; cut = null; out.length = 91; continue; }
      out.push(JSON.stringify([w.at('hips').toArray(), w.soles(), w.mira.object3d.position.toArray()]));
    }
    return out;
  };
  const a = await play();
  assert.deepEqual(await play(), a, 'the same run twice');
  assert.deepEqual((await play(120)).slice(0, 180), a.slice(0, 180), 'the same from its own state');
});

// AB-A-0429: a character's capsule comes back on where the character is put, not where it went off. Getting out of
// something heavy used to leave the capsule inside it for one step, which threw the two apart (a 600 kg coach, tens of
// metres up).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Object3D } from 'three';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree } from '@vrmxg/core';
import { loadRapier, installPhysics } from '@vrmxg/physics';
import { installCharacters } from '@vrmxg/character';
import { available, read, vrmxaCore, testAnimations } from './fixtures.mjs';

installPortableMath();
const OK = available('spec', 'core', 'coreAnim');
const SKIP = OK ? false : 'needs vrmx-specification/assets/spec/spec.vrm and vrmx-core beside this repository';
const R = OK ? await loadRapier() : null;
const core = OK ? await vrmxaCore() : null;
const anims = OK ? await testAnimations(core, { actions: true }) : null;

const WHEELS = [[-0.9, 0.35, 0.8], [0.9, 0.35, 0.8], [-0.9, 0.35, -0.8], [0.9, 0.35, -0.8]].map((at) => ({ at, radius: 0.35, rest: 0.2 }));
const PARKED = WHEELS.map(() => ({ brake: 42 }));

/** A floor, a character, and a parked 600 kg wagon on its springs: a bed (1.5 × 0.4 × 2 m, its top 0.8 m up) with two seats. */
async function setup() {
  const tree = new SceneTree({ registry: m0Registry(), seed: 1 });
  const physics = installPhysics(tree, R);
  const lib = installCharacters(tree, { resolve: () => read('spec'), vrmxaCore: core, stubTextures: true });
  lib.setAnimations('spec.vrm', anims);
  const doc = {
    format: 'vrmxs', version: 1, id: 'body-follows', assets: [{ id: 'spec', type: 'vrm', ref: 'spec.vrm' }],
    nodes: [
      { id: 'floor', type: 'Collider', transform: { p: [0, -0.1, 0] }, props: { shape: 'box', size: [60, 0.2, 60] } },
      { id: 'wagon', type: 'RigidBody', transform: { p: [0, 0, 0] } },
      { id: 'bed', type: 'Collider', parent: 'wagon', transform: { p: [0, 0.6, 0] }, props: { shape: 'box', size: [1.5, 0.4, 2], mass: 600 } },
      { id: 'mira', type: 'Character', asset: 'spec', transform: { p: [3, 0, 0] } },
    ],
  };
  await lib.prepare(doc);
  tree.instantiate(doc);
  const mira = /** @type {any} */ (tree.find('mira')), cart = /** @type {any} */ (tree.find('wagon'));
  // seats as an Item has them: the hips' place, her feet a little into the bed, and a place to get out on each side
  const seats = [0.35, -0.35].map((x) => {
    const node = new Object3D(), exit = new Object3D();
    node.position.set(x, 1.2, 0); exit.position.set(Math.sign(x) * 1.5, 0, 0);
    cart.object3d.add(node, exit);
    return { node, exit };
  });
  cart.seatPoints = () => seats;
  cart.itemTags = () => [];
  const springs = physics.world.createVehicle(cart.body, { wheels: WHEELS });
  const run = (steps, each) => { for (let k = 0; k < steps; k++) { springs.update(1 / 60, PARKED); tree.step(); each?.(); } };
  /** Run, and say how far the wagon ever got from where it is now, in metres. */
  const strays = (steps) => { const from = cart.object3d.position.clone(); let far = 0; run(steps, () => { far = Math.max(far, cart.object3d.position.distanceTo(from)); }); return far; };
  return { mira, cart, run, strays };
}
const capsuleX = (c) => c.physics.world.world.getCollider(c.collider).translation().x;

test('getting out of a parked wagon leaves it standing, on either side', { skip: SKIP }, async () => {
  const { mira, cart, run, strays } = await setup();
  run(120);
  for (const [seat, side] of [[0, 1], [1, -1]]) {
    mira.sitOn(cart, seat);
    run(60);
    mira.standUp();
    const put = capsuleX(mira), far = strays(120), p = mira.object3d.position;
    assert.ok(far < 0.01, `seat ${seat + 1}: the wagon stayed (it got ${far.toFixed(3)} m away)`);
    assert.ok(Math.abs(put - side * 1.5) < 0.01, `seat ${seat + 1}: her capsule was at the exit at once (x ${put.toFixed(2)})`);
    assert.ok(Math.abs(p.x - side * 1.5) < 0.05 && Math.abs(p.y) < 0.05, `seat ${seat + 1}: she stands at the exit (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
  }
});

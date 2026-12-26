// W3 (AB-T-0515): interaction with VRMXI items, a real character (spec.vrm) driven through the action map, the
// specification's item fixtures. Skips without vrmx-specification and vrmx-core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree } from '@vrmxg/core';
import { loadRapier, installPhysics } from '@vrmxg/physics';
import { installInput, VirtualDevice } from '@vrmxg/input';
import { installCharacters } from '@vrmxg/character';
import { installItems } from '@vrmxg/item';
import { installInteraction } from '@vrmxg/interact';
import { captureWorld, restoreWorld, recordRun, compareRuns } from '@vrmxg/snapshot';
import { SPEC, NEEDS, fixture, specChecker } from '../../item/test/fixtures.mjs';
import { available, vrmxaCore, read, testAnimations } from '../../character/test/fixtures.mjs';

installPortableMath();
const OK = SPEC && available('core', 'coreAnim', 'spec');
const SKIP = OK ? false : `${NEEDS}, spec.vrm and vrmx-core`;
const R = OK ? await loadRapier() : null;
const core = OK ? await vrmxaCore() : null;
const check = OK ? await specChecker() : null;
const anims = OK ? await testAnimations(core, { actions: true }) : null;
const files = OK ? Object.fromEntries(['items/door.vrmxi', 'items/stool.vrmxi', 'items/key-pickup.vrmxi', 'items/switch.vrmxi'].map((k) => [k, fixture(k)])) : {};

// Mira at the origin facing +Z (the player controller with no camera walks along +Z on W). The door 2.5 m ahead, a
// stool to her right, a key on the floor to her left, a switch behind.
const scene = () => ({
  format: 'vrmxs', version: 1, id: 'interact',
  assets: [{ id: 'door', type: 'vrmxi', ref: 'items/door.vrmxi' }, { id: 'stool', type: 'vrmxi', ref: 'items/stool.vrmxi' }, { id: 'key', type: 'vrmxi', ref: 'items/key-pickup.vrmxi' }, { id: 'switch', type: 'vrmxi', ref: 'items/switch.vrmxi' }, { id: 'mira', type: 'vrm', ref: 'spec.vrm' }],
  nodes: [
    { id: 'floor', type: 'Collider', transform: { p: [0, -0.1, 0] }, props: { shape: 'box', size: [30, 0.2, 30] } },
    { id: 'door', type: 'Item', asset: 'door', transform: { p: [0, 0, 2.5], q: [0, 1, 0, 0] } },
    { id: 'stool', type: 'Item', asset: 'stool', transform: { p: [4, 0, 0] } },
    { id: 'key', type: 'Item', asset: 'key', transform: { p: [-4, 0, 0] } },
    { id: 'switch', type: 'Item', asset: 'switch', transform: { p: [0, 0, -4] } },
    { id: 'mira', type: 'Character', asset: 'mira', behaviours: [{ use: 'player' }] },
  ],
});

async function world() {
  const tree = new SceneTree({ registry: m0Registry(), seed: 4 });
  const input = installInput(tree);
  installPhysics(tree, R);
  const items = installItems(tree, { resolve: (ref) => files[ref], vrmxaCore: core, check, stubTextures: true });
  const chars = installCharacters(tree, { resolve: () => read('spec'), stubTextures: true });
  chars.setAnimations('spec.vrm', anims);
  const { interact, inventory } = installInteraction(tree);
  const doc = scene();
  await items.prepare(doc); await chars.prepare(doc);
  tree.instantiate(doc);
  return { tree, input, interact, inventory, dev: input.addDevice(new VirtualDevice()), mira: tree.find('mira') };
}
const tap = (w, key) => { w.dev.press(key); w.tree.step(); w.dev.release(key); w.tree.step(); };
// a sensor's overlap updates in the physics step; the service reads it at the start of the next: three steps after a move
const face = (w, x, z, yaw) => { w.mira.placeAt(x, 0, z, yaw); w.tree.run(3); };

test('walking up to the door focuses it, the prompt names the verb, and interact opens it with the use slot', { skip: SKIP }, async () => {
  const w = await world();
  const seen = [];
  w.mira.on('focusChanged', (f) => seen.push(f.prompt));
  w.tree.run(10);
  assert.deepEqual(w.interact.prompts(), [], 'nothing in reach at the start');
  w.dev.press('KeyW');
  for (let k = 0; k < 120 && !w.interact.prompts().length; k++) w.tree.step();
  w.dev.release('KeyW');
  assert.deepEqual(w.interact.prompts().map((p) => [p.item, p.verb, p.prompt]), [['door', 'open', 'Open']]);
  const log = [];
  w.tree.find('door').on('stateChanged', (e) => log.push(e.to));
  w.mira.on('interacted', (e) => log.push(`${e.verb} ${e.item}`));
  tap(w, 'KeyE');
  assert.deepEqual(log, ['open', 'open door']);
  assert.equal(w.mira.graph.state, 'use', 'the use slot plays');
  w.dev.press('KeyW'); w.tree.run(10);
  assert.ok(w.mira.object3d.position.z < 1.5, 'no walking while the action plays');
  w.tree.run(60); w.dev.release('KeyW');
  assert.deepEqual(seen.slice(0, 1), ['Open']);
});

test('sitting puts the character on the seat point with sit then sitIdle; moving stands it up at the exit, control back', { skip: SKIP }, async () => {
  const w = await world();
  face(w, 3.2, 0, Math.PI / 2); // just left of the stool, facing it (+X)
  assert.deepEqual(w.interact.prompts().map((p) => p.verb), ['sit']);
  tap(w, 'KeyE');
  const seat = w.tree.find('stool').seatPoints()[0].node.getWorldPosition(w.mira.object3d.position.clone());
  const p = w.mira.object3d.position;
  assert.ok(Math.hypot(p.x - seat.x, p.z - seat.z) < 1e-3, `under the seat point (following the stool as it settles): ${p.toArray()} vs ${seat.toArray()}`);
  assert.equal(w.mira.graph.state, 'sit');
  w.tree.run(60);
  assert.equal(w.mira.graph.state, 'sitIdle', 'settles into sitIdle');
  const hips = w.mira.vrm.humanoid.getRawBoneNode('hips').getWorldPosition(seat.clone()), point = w.tree.find('stool').seatPoints()[0].node.getWorldPosition(seat.clone());
  assert.ok(Math.hypot(hips.x - point.x, hips.z - point.z) < 0.01 && Math.abs(hips.y - point.y - 0.1) < 0.01, `the hips over the seat point, the body on the seat (character/test/seat.test.mjs): ${hips.toArray()} vs ${point.toArray()}`);
  assert.ok(w.mira.ctrl.seat);
  w.dev.press('KeyW'); w.tree.step(); w.dev.release('KeyW'); w.tree.step();
  assert.equal(w.mira.ctrl.seat, null, 'moving stands her up');
  assert.equal(w.mira.graph.state, 'stand');
  const exit = w.tree.find('stool').seatPoints()[0].exit.getWorldPosition(w.mira.object3d.position.clone());
  assert.ok(Math.hypot(w.mira.object3d.position.x - exit.x, w.mira.object3d.position.z - exit.z) < 0.05, 'at the exit point');
  w.tree.run(60);
  const before = w.mira.object3d.position.clone();
  w.dev.press('KeyW'); w.tree.run(30); w.dev.release('KeyW');
  assert.ok(w.mira.object3d.position.distanceTo(before) > 0.3, 'and she walks again');
});

test('taking a key puts it in the inventory and removes it from the world', { skip: SKIP }, async () => {
  const w = await world();
  face(w, -3.2, 0, -Math.PI / 2);
  assert.deepEqual(w.interact.prompts().map((p) => p.verb), ['take']);
  tap(w, 'KeyE');
  assert.equal(w.tree.find('key'), null, 'gone from the scene');
  assert.deepEqual(w.inventory.list('mira').map((e) => e.type), ['pickup']);
  assert.equal(w.mira.graph.state, 'take', 'the take slot plays (the equip clip until VRMXA has take)');
});

test('an item that offers several things: interact_next goes on to the next, and interact does the one shown (AB-A-0431)', { skip: SKIP }, async () => {
  const w = await world(), key = w.tree.find('key'), take = key.verbs.find((v) => v.verb === 'take'), did = [];
  key.verbs = [{ ...take, verb: 'use', prompt: 'Read the tag' }, take, { ...take, verb: 'talk', prompt: undefined }];
  key.on('verb', (e) => did.push(e.verb));
  const seen = []; w.mira.on('focusChanged', (f) => seen.push(f.verb));
  face(w, -3.2, 0, -Math.PI / 2);
  const shown = () => { const [p] = w.interact.prompts(); return [p.verb, ...(p.more ?? []).map((m) => m.verb)]; };
  assert.deepEqual(w.interact.prompts(), [{ actor: 'mira', item: 'key', verb: 'use', prompt: 'Read the tag', more: [{ verb: 'take', prompt: 'Pick up' }, { verb: 'talk', prompt: 'talk' }] }], 'the first in the file, and what else there is');
  tap(w, 'KeyQ'); assert.deepEqual(shown(), ['take', 'talk', 'use']);
  w.tree.run(30); assert.deepEqual(shown(), ['take', 'talk', 'use'], 'it stays chosen');
  tap(w, 'KeyQ'); tap(w, 'KeyQ'); assert.deepEqual(shown(), ['use', 'take', 'talk'], 'and round');
  const snap = (tap(w, 'KeyQ'), captureWorld(w.tree)), B = await world(); B.tree.find('key').verbs = key.verbs;
  restoreWorld(B.tree, snap); B.tree.run(5); assert.equal(B.interact.prompts()[0].verb, 'take', 'a save keeps what was chosen');
  face(w, 3.2, 0, Math.PI / 2); assert.deepEqual(w.interact.prompts(), [{ actor: 'mira', item: 'stool', verb: 'sit', prompt: 'Sit' }], 'an item with one thing to do says so and no more');
  tap(w, 'KeyQ'); assert.deepEqual(shown(), ['sit']);
  face(w, -3.2, 0, -Math.PI / 2); assert.deepEqual(shown(), ['use', 'take', 'talk'], 'back at the key: from the first again');
  tap(w, 'KeyE'); assert.deepEqual(did, ['use']); w.tree.run(120);
  tap(w, 'KeyQ'); tap(w, 'KeyE');
  assert.deepEqual(did, ['use', 'take']); assert.equal(w.tree.find('key'), null, 'and taken, though it is the second in the file');
  assert.deepEqual(seen.slice(0, 5), ['use', 'take', 'talk', 'use', 'take']);
});

test('of what she can reach, the file\'s first is offered as she steps into its zone, unless she chose another herself', { skip: SKIP }, async () => {
  const w = await world(), door = w.tree.find('door'), near = door.verbs.find((v) => v.verb === 'open');
  door.verbs = [near, { verb: 'use', prompt: 'Knock', range: 9 }]; // the door's own zone before a wide one round it, as VRMX-I §8 has it
  face(w, 0, -1, 0); assert.deepEqual(w.interact.prompts().map((p) => [p.verb, p.more]), [['use', undefined]], 'out of the small zone');
  face(w, 0, 1.6, 0); assert.equal(w.interact.prompts()[0].verb, 'open', 'inside it');
  tap(w, 'KeyQ'); face(w, 0, 1.65, 0); assert.equal(w.interact.prompts()[0].verb, 'use', 'hers, once she chose');
});

test('a run with interactions is identical twice, and restores from a snapshot taken while seated and after a take', { skip: SKIP }, async () => {
  const script = (w) => (step) => {
    if (step === 5) w.mira.placeAt(-3.2, 0, 0, -Math.PI / 2);
    if (step === 10) w.dev.press('KeyE'); if (step === 12) w.dev.release('KeyE');            // take the key
    if (step === 80) w.mira.placeAt(3.2, 0, 0, Math.PI / 2);
    if (step === 85) w.dev.press('KeyE'); if (step === 87) w.dev.release('KeyE');            // sit
    if (step === 200) w.dev.press('KeyD'); if (step === 202) w.dev.release('KeyD');          // stand up
    if (step === 260) w.mira.placeAt(0, 0, 1.6, 0);
    if (step === 265) w.dev.press('KeyE'); if (step === 267) w.dev.release('KeyE');          // open the door
  };
  const A = await world(), B = await world();
  const ra = recordRun(A.tree, 360, { onStep: script(A) }), rb = recordRun(B.tree, 360, { onStep: script(B) });
  assert.equal(compareRuns(ra, rb), null);
  assert.equal(A.tree.find('door').current, 'open');
  // snapshot at 150: key taken, seated
  const C = await world();
  recordRun(C.tree, 150, { onStep: script(C) });
  assert.ok(C.mira.ctrl.seat);
  const snap = captureWorld(C.tree);
  const rest = recordRun(C.tree, 210, { onStep: script(C) });
  const D = await world();
  restoreWorld(D.tree, snap);
  assert.equal(D.tree.find('key'), null, 'the taken key stays taken');
  assert.equal(compareRuns(rest, recordRun(D.tree, 210, { onStep: script(D) })), null);
});


test('carry (M5 W7): a take verb with carry plays it on the upper-body layer while she walks; release lets it go', { skip: SKIP }, async () => {
  const carryAnims = await testAnimations(core, { actions: true, carry: true });
  const tree = new SceneTree({ registry: m0Registry(), seed: 4 });
  const input = installInput(tree);
  installPhysics(tree, R);
  const items = installItems(tree, { resolve: (ref) => files[ref], vrmxaCore: core, check, stubTextures: true });
  const chars = installCharacters(tree, { resolve: () => read('spec'), stubTextures: true });
  chars.setAnimations('spec.vrm', carryAnims);
  const { interact, inventory } = installInteraction(tree);
  const doc = scene();
  await items.prepare(doc); await chars.prepare(doc);
  tree.instantiate(doc);
  const mira = /** @type {any} */ (tree.find('mira')), key = /** @type {any} */ (tree.find('key'));
  key.verbs.find((v) => v.verb === 'take').carry = 'carry'; // a tray's take verb would say so in its item
  mira.placeAt(-3.2, 0, 0, -Math.PI / 2); tree.run(3);
  assert.deepEqual(interact.request('mira', 'key', 'take').into, 'inventory');
  assert.equal(inventory.list('mira')[0].carry, 'upperBody', 'the entry knows its layer');
  assert.ok(mira.layers.playing('upperBody'), 'the carry slot plays on the upper body');
  assert.equal(mira.layers.state.get('upperBody').clip, carryAnims.sha.carry);
  const dev = input.addDevice(new VirtualDevice());
  tree.run(70); // the take action ends
  dev.press('KeyW'); tree.run(60);
  assert.equal(mira.graph.state, 'move', 'walking');
  assert.ok(mira.getState().layers, 'the carry is in her state');
  const id = inventory.list('mira')[0].id; // the item's own id (VRMXI), as the inventory keeps it
  const entry = interact.release('mira', id);
  assert.equal(entry.carry, 'upperBody');
  assert.deepEqual(inventory.list('mira'), []);
  assert.equal(mira.layers.playing('upperBody'), false, 'released: the layer fades out');
  tree.run(30);
  assert.equal(mira.getState().layers, undefined, 'and leaves no state');
  assert.equal(interact.release('mira', id), null, 'nothing left to release');
});

test('a carry that can\'t play refuses the take before anything changes (M5 W7)', { skip: SKIP }, async () => {
  const w = await world();
  const key = /** @type {any} */ (w.tree.find('key'));
  Object.assign(key.verbs.find((v) => v.verb === 'take'), { carry: 'carry', carryLayer: 'tray' }); // no such layer
  w.mira.placeAt(-3.2, 0, 0, -Math.PI / 2); w.tree.run(3);
  assert.throws(() => w.interact.request('mira', 'key', 'take'), /no layer "tray"/);
  assert.ok(w.tree.find('key'), 'the key is still in the world');
  assert.deepEqual(w.inventory.list('mira'), [], 'and not in her inventory');
  assert.notEqual(w.mira.graph.state, 'take', 'and she didn\'t start taking it');
});

test('a carry goes with the inventory to the next scene and is held there from its first step; a connection releases it (M5 W7)', { skip: SKIP }, async () => {
  const carryAnims = await testAnimations(core, { actions: true, carry: true });
  const build = async () => {
    const tree = new SceneTree({ registry: m0Registry(), seed: 4 });
    installInput(tree); installPhysics(tree, R);
    const items = installItems(tree, { resolve: (ref) => files[ref], vrmxaCore: core, check, stubTextures: true });
    const chars = installCharacters(tree, { resolve: () => read('spec'), stubTextures: true });
    chars.setAnimations('spec.vrm', carryAnims);
    const { interact, inventory } = installInteraction(tree);
    const doc = scene();
    await items.prepare(doc); await chars.prepare(doc);
    tree.instantiate(doc);
    return { tree, interact, inventory, mira: /** @type {any} */ (tree.find('mira')) };
  };
  const A = await build();
  A.tree.find('key').verbs.find((v) => v.verb === 'take').carry = 'carry';
  A.mira.placeAt(-3.2, 0, 0, -Math.PI / 2); A.tree.run(3);
  A.interact.request('mira', 'key', 'take');
  A.tree.run(10);
  // the scene changes: GameFlow hands the inventory over with carryTo; the character in the new world starts with no layer
  const B = await build();
  A.inventory.carryTo(B.inventory);
  assert.equal(B.mira.layers.playing('upperBody'), false);
  const snap = captureWorld(B.tree); // a save on the boundary, before the new world's first step
  B.tree.step();
  assert.ok(B.mira.layers.playing('upperBody'), 'held again on the arrival step');
  assert.equal(B.mira.layers.state.get('upperBody').w, 1, 'at once, as she was carrying it');
  assert.equal(B.inventory.list('mira')[0].carryPending, undefined);
  const C = await build();
  restoreWorld(C.tree, snap);
  C.tree.step();
  assert.equal(JSON.stringify(C.mira.getState().layers), JSON.stringify(B.mira.getState().layers), 'the boundary save restores to the same');
  // a scene connection ends the carry: the Character's releaseCarry action
  const entry = B.tree.call(B.mira, 'releaseCarry', {});
  assert.equal(entry?.carry, 'upperBody');
  assert.deepEqual(B.inventory.list('mira'), []);
  assert.equal(B.mira.layers.playing('upperBody'), false);
});

test('a carry slot naming a clip she doesn\'t have refuses the take before anything changes (M5 W7)', { skip: SKIP }, async () => {
  const w = await world();
  w.tree.find('key').verbs.find((v) => v.verb === 'take').carry = 'carry';
  w.mira.graph.slots.carry = { clips: [{ clip: 'f'.repeat(64), weight: 1 }] }; // a slot whose clip isn't hers
  w.mira.placeAt(-3.2, 0, 0, -Math.PI / 2); w.tree.run(3);
  assert.throws(() => w.interact.request('mira', 'key', 'take'), /names a clip she doesn't have/);
  assert.ok(w.tree.find('key'));
  assert.deepEqual(w.inventory.list('mira'), []);
});

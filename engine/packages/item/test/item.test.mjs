// W2 (AB-T-0514): items in the engine, on the specification's own fixtures and checker (VRMX-I, and VRMX-W's world form).
// Skips without vrmx-specification and vrmx-core beside the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree, Behaviour } from '@vrmxg/core';
import { loadRapier, installPhysics } from '@vrmxg/physics';
import { captureWorld, restoreWorld, recordRun, compareRuns } from '@vrmxg/snapshot';
import { installItems, readItem, itemPhysics, ItemError } from '@vrmxg/item';
import { SPEC, NEEDS, fixture, expected, specChecker } from './fixtures.mjs';
import { available, vrmxaCore, read } from '../../character/test/fixtures.mjs';
import { installCharacters } from '@vrmxg/character';

installPortableMath();
const OK = SPEC && available('core');
const SKIP = OK ? false : `${NEEDS}, and vrmx-core`;
const R = OK ? await loadRapier() : null;
const core = OK ? await vrmxaCore() : null;
const check = OK ? await specChecker() : null;
const files = OK ? Object.fromEntries(Object.keys(expected().valid).map((k) => [k, fixture(k)])) : {};

// A kinematic body the test moves: from x 2, z 4 through the door's Reach (x within ±0.6) and back; not a character.
const PATH = (k) => (k < 30 ? 4 : k < 90 ? 4 - (3.6 * (k - 30)) / 60 : k < 150 ? 0.4 : 4);
class Walk extends Behaviour { physicsProcess() { this.node.object3d.position.z = PATH(this.tree.clock.step); } }

async function world(items, { seed = 1 } = {}) {
  const tree = new SceneTree({ registry: m0Registry(), behaviours: new Map([['walk', Walk]]), seed });
  installPhysics(tree, R);
  const lib = installItems(tree, { resolve: (ref) => files[ref], vrmxaCore: core, check, stubTextures: true });
  const doc = {
    format: 'vrmxs', version: 1, id: 'items',
    assets: Object.keys(files).map((k) => ({ id: k.replace(/\W/g, '_'), type: k.split('.').pop(), ref: k })),
    nodes: [{ id: 'floor', type: 'Collider', transform: { p: [0, -0.1, 0] }, props: { shape: 'box', size: [30, 0.2, 30] } }, ...items],
  };
  await lib.prepare(doc);
  tree.instantiate(doc);
  return { tree, lib, physics: tree.services.get('physics') };
}
const item = (id, file, extra = {}) => ({ id, type: 'Item', asset: file.replace(/\W/g, '_'), ...extra });

test('every valid fixture reads and checks clean; every invalid one is refused with the codes the specification names', { skip: SKIP }, async () => {
  const exp = expected();
  for (const k of Object.keys(exp.valid)) {
    const r = readItem(fixture(k), { vrmxaCore: core, check, where: k });
    assert.equal(r.manifest.format, k.split('.').pop(), k);
    assert.equal(!!r.wearable, k.endsWith('.vrmxw'), `${k}: only a .vrmxw goes into a closet`);
  }
  for (const [k, e] of Object.entries(exp.invalid)) {
    if (k === 'invalid/embedded-wearable.vrmxi') continue; // read by VRMX-I §10: the next test
    let err = null;
    try { readItem(fixture(k), { vrmxaCore: core, check, where: k }); } catch (x) { err = x; }
    assert.ok(err instanceof ItemError, `${k} is refused (${e.rule})`);
    const codes = new Set(err.problems.map((p) => p.code));
    for (const c of e.spec) assert.ok([...codes].some((x) => x === c || x.startsWith(`${c}`)), `${k}: ${c} named (got ${[...codes].join(', ')})`);
    assert.match(err.message, new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'the message names the file');
  }
});

test('a draft 0.2 pickup is placed without the wearable inside it; any other item inside an item is refused (VRMX-I §10, I25)', { skip: SKIP }, async () => {
  const k = 'invalid/embedded-wearable.vrmxi', old = fixture(k);
  for (const c of [check, undefined]) {
    const r = readItem(old, { vrmxaCore: core, check: c, where: k });
    assert.equal(r.wearable, null, 'it goes into the game\'s inventory only');
    assert.ok(!('takeable' in r.manifest) && !('wearable' in r.manifest), 'and is never written back with it');
    assert.equal(r.warnings.filter((w) => w.code === 'vrmxi.embedded').length, 1);
  }
  const entries = core.readZip(old), m = JSON.parse(new TextDecoder().decode(entries[0].data));
  delete m.takeable; delete m.wearable;
  entries[0].data = new TextEncoder().encode(JSON.stringify(m));
  assert.throws(() => readItem(core.writeZip(entries), { vrmxaCore: core }), /vrmxi\.embedded: wearable\.vrmxw is an item inside an item/);
});

test('a wearable without a world form isn\'t placed, and the message says why (VRMX-W §5.6)', { skip: SKIP }, () => {
  const entries = core.readZip(fixture('items/sword-world.vrmxw')).filter((e) => e.name !== 'world.glb'), m = JSON.parse(new TextDecoder().decode(entries[0].data));
  delete m.world; delete m.verbs;
  entries[0].data = new TextEncoder().encode(JSON.stringify(m));
  assert.throws(() => readItem(core.writeZip(entries), { vrmxaCore: core, where: 'sword.vrmxw' }), /sword\.vrmxw: refused \(vrmxw\.world: it has no world form .* can be worn but not placed/);
});

test('bodies and sensors that share a name, or have none, are kept apart (item core IC5)', () => {
  const body = { motion: { mass: 1 }, collider: { geometry: { shape: 0 } } };
  const plan = itemPhysics({ extensions: { KHR_implicit_shapes: { shapes: [{ type: 'box' }] } }, nodes: ['Crate', 'Crate', undefined].map((name) => ({ ...(name ? { name } : {}), extensions: { KHR_physics_rigid_bodies: body } })) });
  assert.deepEqual(plan.bodies.map((b) => b.name), ['Crate', 'Crate~1', 'node~2']);
  assert.deepEqual(plan.colliders.map((c) => [c.name, c.body]), [['Crate', 0], ['Crate~1', 1], ['node~2', 2]]);
});

test('every M1 type instantiates as an Item node with its bodies, colliders, sensors and joints', { skip: SKIP }, async () => {
  const { tree, physics } = await world([
    item('door', 'items/door.vrmxi', { transform: { p: [0, 0, 0] } }),
    item('chest', 'items/chest.vrmxi', { transform: { p: [4, 0, 0] } }),
    item('sword', 'items/sword-world.vrmxw', { transform: { p: [8, 0.9, 0] } }),
    item('key', 'items/key-pickup.vrmxi', { transform: { p: [8, 0.9, 2] } }),
    item('switch', 'items/switch.vrmxi', { transform: { p: [12, 0, 0] } }),
    item('stool', 'items/stool.vrmxi', { transform: { p: [16, 0, 0] } }),
    item('spawn', 'items/spawn.vrmxi', { transform: { p: [20, 0, 0] } }),
    item('fern', 'items/prop.vrmxi', { transform: { p: [24, 0, 0] } }),
  ]);
  tree.run(5);
  const door = tree.find('door');
  assert.equal(door.current, 'closed', 'starts in its first state');
  assert.deepEqual(door.offered().map((v) => v.prompt), ['Open']);
  assert.equal(door.jointHandles.size, 1);
  assert.ok(door.sensorHandles.has('Reach'));
  assert.equal(tree.find('chest').parts.get('Lid pivot')?.proxy.bodyType, 'kinematic');
  assert.ok(tree.find('stool').seatPoints()[0].node, 'the seat point is a model node');
  assert.ok(tree.find('spawn').spawnPoint(), 'the spawn point is a model node');
  const sword = tree.find('sword');
  assert.equal(sword.manifest.type, 'pickup', 'what it is in the world, not where it is worn');
  assert.equal(sword.current, 'held', 'one list of states for wearing and the world: it lies there in its first');
  assert.equal(sword.parts.size, 1, 'its world form\'s body');
  assert.deepEqual(sword.wearableBytes(), files['items/sword-world.vrmxw'], 'the file itself, byte for byte');
  assert.equal(tree.find('key').wearableBytes(), null, 'a .vrmxi is no wearable');
  const fern = tree.find('fern');
  assert.deepEqual([fern.manifest.type, fern.current, fern.offered()], ['prop', null, []], 'a plain prop: a model and its metadata');
  assert.equal(physics.raycast([0, 1, 3], [0, 0, -1], 5)?.node, 'door', 'a ray hits the door, and names the item');
});

test('the door opens and closes from its verbs; the hinge moves the leaf; locked offers nothing', { skip: SKIP }, async () => {
  const { tree } = await world([item('door', 'items/door.vrmxi'), item('locked', 'items/door.vrmxi', { transform: { p: [5, 0, 0] }, props: { state: 'locked' } })]);
  const door = tree.find('door'), log = [];
  door.on('stateChanged', (e) => log.push(`${e.from}->${e.to}`));
  door.on('verb', (e) => log.push(`verb ${e.verb}`));
  tree.run(10);
  const leaf = door.part('Leaf'), q0 = leaf.quaternion.clone();
  const r = door.perform({ verb: 'open', by: 'mira' });
  assert.deepEqual(r, { verb: 'open', to: 'open', slot: 'use', prompt: 'Open' });
  tree.run(180);
  const angle = 2 * Math.acos(Math.min(1, Math.abs(leaf.quaternion.dot(q0))));
  assert.ok(Math.abs(angle - 1.6) < 0.1, `the leaf swung to the open state's target (${angle.toFixed(3)} rad)`);
  assert.deepEqual(door.offered().map((v) => v.prompt), ['Close']);
  door.perform({ verb: 'open' });
  tree.run(180);
  assert.ok(2 * Math.acos(Math.min(1, Math.abs(leaf.quaternion.dot(q0)))) < 0.05, 'and closed again');
  assert.deepEqual(log, ['verb open', 'closed->open', 'verb open', 'open->closed']);
  const locked = tree.find('locked');
  assert.equal(locked.current, 'locked');
  assert.equal(locked.perform({ verb: 'open' }), null, 'a locked door offers nothing');
  locked.enterState({ state: 'closed' });
  assert.equal(locked.perform({ verb: 'open' })?.to, 'open', 'the game unlocks it by setting its state');
});

test('an item placed larger in a scene is larger to bump into too: its shapes, its joints and where it can be reached (VRMX-S §6)', { skip: SKIP }, async () => {
  // the same door as it is and at one and a half times its size, seen by the same rays in its own measure
  const { tree, physics } = await world([item('door', 'items/door.vrmxi'), item('large', 'items/door.vrmxi', { transform: { p: [8, 0, 0], s: [1.5, 1.5, 1.5] } })]);
  tree.run(30);
  const hits = (x, k) => [[0, 1, 3], [0.3, 0.4, 3], [-0.3, 1.9, 3]].map(([a, y, z]) => { const h = physics.raycast([x + a * k, y * k, z * k], [0, 0, -1], 10 * k); return h && [+(h.distance / k).toFixed(3), h.colliderNode.split('#')[1] ?? '']; });
  assert.ok(hits(0, 1).some(Boolean), 'the rays meet the door');
  assert.deepEqual(hits(8, 1.5), hits(0, 1));
  const reach = (id) => { const [h] = tree.find(id).sensorHandles.values(), c = physics.world.world.getCollider(h).shape.halfExtents; return [c.x, c.y, c.z]; };
  reach('large').forEach((v, i) => assert.ok(Math.abs(v - reach('door')[i] * 1.5) < 1e-5));
  const swing = (id) => { const d = tree.find(id), leaf = d.part('Leaf'); d.perform({ verb: 'open' }); tree.run(200); return { turned: 2 * Math.acos(Math.min(1, Math.abs(leaf.quaternion.w))), p: leaf.position.toArray() }; };
  const a = swing('door'), b = swing('large');
  assert.ok(Math.abs(a.turned - 1.6) < 0.1 && Math.abs(b.turned - 1.6) < 0.1, `both swing open (${a.turned.toFixed(2)}, ${b.turned.toFixed(2)})`);
  a.p.forEach((v, i) => assert.ok(Math.abs(v - b.p[i]) < 0.02, 'about the hinge it hangs on')); // in the item's own measure
});

test('the chest\'s lid and the switch\'s lever move by their own animations, kinematic bodies following; shown meshes follow state', { skip: SKIP }, async () => {
  const { tree, physics } = await world([item('chest', 'items/chest.vrmxi'), item('switch', 'items/switch.vrmxi', { transform: { p: [3, 0, 0] } })]);
  tree.run(2);
  const chest = tree.find('chest'), lid = chest.parts.get('Lid pivot').proxy;
  const before = physics.world.bodyPose(lid.body).q;
  chest.perform({ verb: 'open' });
  tree.run(90);
  const after = physics.world.bodyPose(lid.body).q;
  assert.ok(new Quaternion(...before).angleTo(new Quaternion(...after)) > 0.5, 'the kinematic lid turned in physics with its animation');
  const sw = tree.find('switch');
  const shownIn = (st) => sw.states.find((s) => s.name === st).show ?? [];
  const lit = shownIn('on')[0];
  assert.equal(sw.part(lit).visible, false, `${lit} hidden while off`);
  sw.perform({ verb: 'use' });
  tree.run(30);
  assert.equal(sw.current, 'on');
  assert.equal(sw.part(lit).visible, true, `${lit} shown when on`);
});

test('a part that already is where a state\'s animation leaves it stays there; the others move, and a swing plays every time (VRMX-I §7.1)', { skip: SKIP }, async () => {
  const doc = [item('chest', 'items/chest.vrmxi')], turn = (deg) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (deg * Math.PI) / 180).toArray();
  // the lid and the item itself as two doors that open one by one, their states' clips made here
  const two = async () => {
    const { tree } = await world(doc), chest = tree.find('chest'), other = chest.part('Lid pivot').children[0], track = (n, ...at) => new QuaternionKeyframeTrack(`${n.name}.quaternion`, at.map((_, i) => i * 0.5), at.flatMap(turn));
    const lid = chest.part('Lid pivot'), clip = (name, ...tracks) => { const c = new AnimationClip(name, -1, tracks); chest.clips.set(name, c); return name; };
    chest.states = [
      { name: 'shut', play: clip('Shut', track(lid, 80, 0), track(other, 30, 0)) }, { name: 'a', play: clip('A', track(lid, 0, 80), track(other, 30, 0)) },
      { name: 'both', play: clip('Both', track(lid, 0, 80), track(other, 0, 30)) }, { name: 'locked', play: 'Shut' }, { name: 'rung', play: clip('Ring', track(other, 0, 20, 0)) },
    ];
    lid.quaternion.identity(); other.quaternion.identity(); chest.current = 'shut'; chest.applyState('shut', { instant: true });
    const at = (o) => (2 * Math.acos(Math.min(1, Math.abs(o.quaternion.w))) * 180) / Math.PI;
    /** How far each goes on the way to a state, and where it ends. */
    const go = (state) => { chest.enterState({ state }); const most = [0, 0], least = [180, 180]; for (let k = 0; k < 40; k++) { tree.step(); [lid, other].forEach((o, i) => { most[i] = Math.max(most[i], at(o)); least[i] = Math.min(least[i], at(o)); }); } return { most: most.map(Math.round), least: least.map(Math.round), end: [lid, other].map((o) => Math.round(at(o))) }; };
    return { tree, chest, go };
  };
  const { go } = await two();
  assert.deepEqual(go('a'), { most: [80, 0], least: [3, 0], end: [80, 0] }, 'only the lid opens');
  assert.deepEqual(go('both'), { most: [80, 30], least: [80, 1], end: [80, 30] }, 'the lid stays open while the other opens');
  assert.deepEqual(go('a').least, [80, 0]);
  assert.deepEqual(go('shut').most[1], 0, 'the other stays shut while the lid shuts');
  assert.deepEqual(go('locked').most, [0, 0], 'the same clip again moves nothing');
  assert.equal(go('rung').most[1], 20, 'a swing ends where it began, and plays');
  // and it is in the snapshot: restored on the way, the part that stays still stays
  const A = await two(), B = await two();
  A.go('a'); A.chest.enterState({ state: 'both' }); A.tree.run(10); const snap = captureWorld(A.tree);
  restoreWorld(B.tree, snap); assert.deepEqual(B.chest.anim.play.stay, [0]);
  assert.equal(compareRuns(recordRun(A.tree, 40), recordRun(B.tree, 40)), null);
});

test('a sensor reports a character entering and leaving by its name; other bodies and the item\'s own parts don\'t count', { skip: SKIP || (available('spec') ? false : 'needs spec.vrm') }, async () => {
  const tree = new SceneTree({ registry: m0Registry(), behaviours: new Map([['walk', Walk]]) });
  installPhysics(tree, R);
  const lib = installItems(tree, { resolve: (ref) => files[ref], vrmxaCore: core, check, stubTextures: true });
  const chars = installCharacters(tree, { resolve: () => read('spec'), stubTextures: true });
  const doc = {
    format: 'vrmxs', version: 1, id: 'sense', assets: [{ id: 'door', type: 'vrmxi', ref: 'items/door.vrmxi' }, { id: 'spec', type: 'vrm', ref: 'spec.vrm' }],
    nodes: [
      { id: 'floor', type: 'Collider', transform: { p: [0, -0.1, 0] }, props: { shape: 'box', size: [30, 0.2, 30] } },
      { id: 'door', type: 'Item', asset: 'door' },
      { id: 'mira', type: 'Character', asset: 'spec', transform: { p: [0, 0, 4], q: [0, 1, 0, 0] } },
      { id: 'walker', type: 'RigidBody', transform: { p: [2, 0.9, 4] }, props: { bodyType: 'kinematic' }, behaviours: [{ use: 'walk' }] },
      { id: 'walker-shape', type: 'Collider', parent: 'walker', props: { shape: 'capsule', radius: 0.3, height: 1.6 } },
    ],
  };
  await lib.prepare(doc); await chars.prepare(doc);
  tree.instantiate(doc);
  const log = [], door = tree.find('door'), mira = tree.find('mira');
  door.on('entered', (e) => log.push(`entered ${e.sensor} ${e.body}`));
  door.on('exited', (e) => log.push(`exited ${e.sensor} ${e.body}`));
  door.perform({ verb: 'open' }); // the leaf swings through its own Reach: not reported
  for (let k = 0; k < 240; k++) { mira.input.move = k < 150 ? [0, -1.4] : [0, 1.4]; tree.step(); } // in, then back out
  assert.deepEqual(log, ['entered Reach mira', 'exited Reach mira'], 'only the character, once in and once out');
});

test('item state is in the world snapshot: a door snapshotted mid-swing restores and re-simulates bit for bit', { skip: SKIP }, async () => {
  const items = [item('door', 'items/door.vrmxi'), item('chest', 'items/chest.vrmxi', { transform: { p: [4, 0, 0] } }), item('switch', 'items/switch.vrmxi', { transform: { p: [8, 0, 0] } })];
  const A = await world(items);
  A.tree.run(10);
  A.tree.find('door').perform({ verb: 'open' });
  A.tree.find('chest').perform({ verb: 'open' });
  A.tree.find('switch').perform({ verb: 'use' });
  A.tree.run(20); // mid-swing, mid-animation
  const snap = captureWorld(A.tree);
  const rest = recordRun(A.tree, 120, { physicsBytesEvery: 30 });
  const B = await world(items);
  restoreWorld(B.tree, snap);
  assert.equal(B.tree.find('door').current, 'open');
  assert.equal(compareRuns(rest, recordRun(B.tree, 120, { physicsBytesEvery: 30 })), null);
  // and two fresh runs agree
  const C = await world(items), D = await world(items);
  for (const w of [C, D]) { w.tree.run(10); w.tree.find('door').perform({ verb: 'open' }); }
  assert.equal(compareRuns(recordRun(C.tree, 120), recordRun(D.tree, 120)), null);
});

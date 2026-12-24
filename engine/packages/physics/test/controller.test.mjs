// What a character controller does to what it walks into, and where it steps (AB-A-0423, 0430, 0434): a capsule of the
// size of ours (60 cm wide, 1.6 m tall), driven straight through the adapter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPortableMath } from '@vrmxg/dmath';
import { loadRapier, PhysicsWorld } from '@vrmxg/physics';

installPortableMath();
const R = await loadRapier(), WALK = 1.4 / 60;

function world(opts) {
  const w = new PhysicsWorld(R), floor = w.createBody({ type: 'fixed' });
  w.createCollider(floor, { shape: 'box', size: [100, 1, 100], p: [0, -0.5, 0] });
  return { w, floor, kcc: w.createCharacterController(opts) };
}
/** Someone at p, who walks where she is told for some steps (x and z in metres a step) and falls like a character does. */
function walker({ w, kcc }, p) {
  const body = w.createBody({ type: 'kinematic', p: [p[0], 0.825, p[1]] }), collider = w.createCollider(body, { shape: 'capsule', radius: 0.3, height: 1.6 });
  const at = [p[0], 0.825, p[1]]; let vy = 0, highest = at[1];
  return {
    get x() { return at[0]; }, get z() { return at[2]; }, get feet() { return at[1] - 0.8; }, get highest() { return highest - 0.8; },
    walk(dx, dz, steps, each) {
      for (let k = 0; k < steps; k++) {
        vy -= 9.81 / 60; each?.();
        const { movement, grounded } = kcc.move(collider, [dx, vy / 60, dz]);
        for (let i = 0; i < 3; i++) at[i] += movement[i];
        if (grounded) vy = 0;
        if (at[1] > highest) highest = at[1];
        w.setNextKinematicTranslation ? w.setNextKinematicTranslation(body, at) : w.world.getRigidBody(body).setNextKinematicTranslation({ x: at[0], y: at[1], z: at[2] });
        w.step();
      }
    },
  };
}
const block = (w, mass, size, z, friction = 0.5) => { const b = w.createBody({ type: 'dynamic', p: [0, size[1] / 2 + 0.001, z] }); w.createCollider(b, { shape: 'box', size, mass, friction }); return b; };

test('a sensor weighs nothing, so what it hangs on keeps its weight and its balance', () => {
  const { w } = world(), b = w.createBody({ type: 'dynamic', p: [0, 0.1, 0] });
  w.createCollider(b, { shape: 'cylinder', radius: 0.04, height: 0.2, mass: 0.35 });
  w.createCollider(b, { shape: 'box', size: [1.2, 1.7, 1.2], p: [0.02, 0.75, 0], sensor: true });
  w.step();
  const body = w.world.getRigidBody(b);
  assert.ok(Math.abs(body.mass() - 0.35) < 1e-5, `0.35 kg (${body.mass()})`);
  assert.ok(Math.abs(body.localCom().y) < 1e-5 && Math.abs(body.localCom().x) < 1e-5, 'balanced in its own middle, not in its zone\'s');
  const c = w.createBody({ type: 'dynamic', p: [9, 1, 0] }); w.createCollider(c, { shape: 'sphere', radius: 0.2, sensor: true, mass: 2 }); w.step();
  assert.ok(Math.abs(w.world.getRigidBody(c).mass() - 2) < 1e-5, 'unless it is given a mass');
});

test('she pushes a crate along, and can\'t shove what is far heavier than she is', () => {
  const push = (mass, size) => { const s = world(), b = block(s.w, mass, size, 1.2), her = walker(s, [0, 0]); her.walk(0, WALK, 180); return { moved: s.w.bodyPose(b).p[2] - 1.2, her }; };
  const crate = push(9, [0.5, 0.5, 0.5]);
  assert.ok(crate.moved > 1.5, `the crate goes along (${crate.moved.toFixed(2)} m)`);
  const safe = push(900, [1, 1, 1]);
  assert.ok(Math.abs(safe.moved) < 0.01, `900 kg stay where they are (${(safe.moved * 1000).toFixed(1)} mm)`);
  assert.ok(safe.her.z < 0.45, 'and stop her');
});

test('a parked van holds its place when she walks into it, from behind and from the side', () => {
  const van = () => {
    const s = world(), { w } = s, chassis = w.createBody({ type: 'dynamic', p: [0, 0.6, 0], angularDamping: 0.5 });
    w.createCollider(chassis, { shape: 'box', size: [1.6, 1.4, 3], p: [0, 0.5, 0], mass: 900 });
    const at = [[-0.7, 0, 1], [0.7, 0, 1], [-0.7, 0, -1], [0.7, 0, -1]], v = w.createVehicle(chassis, { wheels: at.map((p) => ({ at: p, radius: 0.3, rest: 0.25 })) });
    return { ...s, chassis, parked: () => v.update(1 / 60, at.map(() => ({ brake: 25 }))) };
  };
  for (const [from, dx, dz, axis] of /** @type {Array<[number[], number, number, number]>} */ ([[[0, -3], 0, WALK, 2], [[-2.5, 0], WALK, 0, 0]])) {
    const s = van(); for (let k = 0; k < 90; k++) { s.parked(); s.w.step(); }
    const was = s.w.bodyPose(s.chassis).p[axis], her = walker(s, from); her.walk(dx, dz, 240, s.parked);
    const moved = s.w.bodyPose(s.chassis).p[axis] - was;
    assert.ok(Math.abs(moved) < 0.1, `${(moved * 100).toFixed(1)} cm in three seconds`);
  }
});

test('a thin shut door stops her from wherever she walks at it; a real step still lifts her', () => {
  // the shop door of 3D-build-engine: Rapier alone lifts her by up to 40 cm in 7 of these 272 tries
  for (let i = -8; i <= 8; i++) for (const z of [2, 1.5, 1, 0.8]) for (const speed of [1.4, 1.5, 2, 4]) {
    const s = world(), hinge = s.w.createBody({ type: 'kinematic' }); s.w.createCollider(hinge, { shape: 'box', size: [0.978, 2.218, 0.044], p: [-0.489, 1.117, 0.022] });
    const her = walker(s, [i * 0.05, z]); her.walk(0, -speed / 60, 240);
    assert.ok(her.highest < 0.05, `from ${(i * 0.05).toFixed(2)}, ${z} at ${speed} m/s: feet up to ${(her.highest * 100).toFixed(1)} cm`);
    if (Math.abs(i * 0.05 + 0.489) < 0.489) assert.ok(her.z > 0.3, 'and she doesn\'t get through');
  }
  for (const height of [0.1, 0.18, 0.3]) {
    const s = world(); s.w.createCollider(s.floor, { shape: 'box', size: [3, height, 3], p: [0, height / 2, 2.5] });
    const her = walker(s, [0, 0]); her.walk(0, WALK, 120);
    assert.ok(Math.abs(her.feet - height) < 0.04 && her.z > 2, `up a step of ${height * 100} cm (${(her.feet * 100).toFixed(1)})`);
  }
});

test('pushing and stepping are the same bits twice, and from a snapshot taken on the way', () => {
  const run = (snapAt, from) => {
    const s = world(), b = block(s.w, 30, [0.8, 0.8, 0.8], 1.2, 0.2), her = walker(s, [0.1, 0]), trace = [];
    let snap = null;
    for (let k = 0; k < 150; k++) { if (k === snapAt) { snap = s.w.snapshot(); s.w.restore(snap); } her.walk(0, WALK, 1); trace.push(Float64Array.from([...s.w.bodyPose(b).p, ...s.w.bodyPose(b).q, her.x, her.feet, her.z]).join(',')); }
    return trace;
  };
  const a = run(-1);
  assert.deepEqual(run(-1), a); assert.deepEqual(run(80), a, 'restored while she pushes');
  assert.ok(Number(a.at(-1).split(',')[2]) > 1.25, 'and it did move');
});

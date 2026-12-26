// Loose cylinders set exactly on round things (AB-A-0437): Rapier 0.21 finds no contact between two sharp-edged cylinders
// that touch exactly, one flat on the other, so a cup set on a round table fell through it, and a pile of cups into
// itself. The adapter rounds a loose cylinder's edges, and it weighs what it did.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPortableMath } from '@vrmxg/dmath';
import { loadRapier, PhysicsWorld } from '@vrmxg/physics';

installPortableMath();
const R = await loadRapier();
/** radius and height, as a Collider's props have them */
const THINGS = { cup: [0.02, 0.06], mug: [0.04, 0.1], glass: [0.02, 0.2], plate: [0.1, 0.02], coin: [0.04, 0.008], stool: [0.18, 0.45] };
const TABLES = { 'a table top': [0.4, 0.03], 'a thick slab': [0.4, 0.2], 'a drum': [0.3, 0.45] };
/** Places on a table, spread evenly: out to 80 % of where a thing would still stand whole. */
const PLACES = Array.from({ length: 24 }, (_, i) => { const far = 0.8 * Math.sqrt((i + 0.5) / 24), a = i * 2.399963; return [far * Math.cos(a), far * Math.sin(a)]; });

function tableWorld([radius, height], y = 0.7326) {
  const w = new PhysicsWorld(R);
  w.createCollider(w.createBody({ type: 'fixed', p: [1.02, y, 0.5] }), { shape: 'cylinder', radius, height });
  return { w, top: y + height / 2 };
}
function loose(w, [radius, height], x, bottom, z, mass = 0.3) {
  const y = bottom + height / 2, body = w.createBody({ p: [x, y, z] });
  w.createCollider(body, { shape: 'cylinder', radius, height, mass });
  return { body, sunk: () => y - w.bodyPose(body).p[1] };
}

test('what is set exactly on a round table stays on it', () => {
  for (const [on, table] of Object.entries(TABLES)) for (const [name, size] of Object.entries(THINGS)) for (const gap of [0, 1e-7, 1e-6, 1e-4, -1e-4, -1e-3]) {
    const { w, top } = tableWorld(table), room = table[0] - size[0];
    // each place in a world of its own would take long: they stand far enough apart when each has its own table
    const all = PLACES.map(([px, pz], i) => {
      if (i) w.createCollider(w.createBody({ type: 'fixed', p: [1.02 + i, 0.7326, 0.5] }), { shape: 'cylinder', radius: table[0], height: table[1] });
      return loose(w, size, 1.02 + i + px * room, top + gap, 0.5 + pz * room);
    });
    for (let k = 0; k < 90; k++) w.step();
    const worst = Math.max(...all.map((t) => Math.abs(t.sunk())));
    assert.ok(worst < 0.003, `a ${name} set ${gap * 1000} mm over ${on}: ${(worst * 1000).toFixed(1)} mm off its place`);
  }
});

test('a pile of them doesn\'t fall into itself: it settles no more than a pile of boxes', () => {
  const pile = (shape, [radius, height]) => {
    const w = new PhysicsWorld(R);
    w.createCollider(w.createBody({ type: 'fixed' }), { shape: 'box', size: [4, 1, 4], p: [0, -0.5, 0] });
    const all = Array.from({ length: 6 }, (_, i) => {
      if (shape === 'cylinder') return loose(w, [radius, height], 0, i * height, 0);
      const y = (i + 0.5) * height, body = w.createBody({ p: [0, y, 0] });
      w.createCollider(body, { shape: 'box', size: [radius * 1.772, height, radius * 1.772], mass: 0.3 }); // the same footprint
      return { body, sunk: () => y - w.bodyPose(body).p[1] };
    });
    for (let k = 0; k < 180; k++) w.step();
    return Math.max(...all.map((t) => t.sunk()));
  };
  for (const name of ['cup', 'plate', 'coin']) {
    const round = pile('cylinder', THINGS[name]), square = pile('box', THINGS[name]);
    assert.ok(round < square + 0.001, `six ${name}s: ${(round * 1000).toFixed(1)} mm against ${(square * 1000).toFixed(1)} mm`);
  }
});

test('a loose cylinder weighs what a sharp one would, and only loose ones are rounded', () => {
  const w = new PhysicsWorld(R), type = (c) => w.world.getCollider(c).shapeType();
  for (const [name, [radius, height]] of Object.entries(THINGS)) {
    const spec = /** @type {const} */ ({ shape: 'cylinder', radius, height }), volume = Math.PI * radius * radius * height, near = (a, b, what) => assert.ok(Math.abs(a / b - 1) < 1e-5, `${name}'s ${what}: ${a}, not ${b}`);
    const free = w.createBody({}), c = w.createCollider(free, spec), given = w.createBody({}); w.createCollider(given, { ...spec, mass: 0.35 });
    w.step();
    near(w.colliderVolume(c), volume, 'volume');
    near(w.world.getRigidBody(free).mass(), volume, 'weight at 1 kg/m³');
    near(w.world.getRigidBody(given).mass(), 0.35, 'given weight');
    assert.equal(type(c), R.ShapeType.RoundCylinder);
    const shape = w.world.getCollider(c); near(shape.halfHeight() + shape.roundRadius(), height / 2, 'half height'); near(shape.radius() + shape.roundRadius(), radius, 'radius');
    assert.equal(type(w.createCollider(w.createBody({ type: 'fixed' }), spec)), R.ShapeType.Cylinder, 'a fixed one is as it was: the navmesh reads it');
    assert.equal(type(w.createCollider(w.createBody({ type: 'kinematic' }), spec)), R.ShapeType.Cylinder);
    assert.equal(type(w.createCollider(free, { ...spec, sensor: true })), R.ShapeType.Cylinder);
  }
  const none = w.createBody({}); w.createCollider(none, { shape: 'cylinder', radius: 0, height: 0.1 }); w.step();
  assert.ok(Number.isFinite(w.world.getRigidBody(none).mass()), 'one without a width is no trouble');
});

test('it falls the same twice, and from a snapshot taken as it lands', () => {
  const run = (snapAt) => {
    const { w, top } = tableWorld(TABLES['a table top']), cups = [0, 1, 2].map((i) => loose(w, THINGS.cup, 1.02 + 0.03 * i, top + 0.04 * i + 0.01, 0.5)), trace = [];
    for (let k = 0; k < 120; k++) { if (k === snapAt) w.restore(w.snapshot()); w.step(); trace.push(cups.map((c) => { const { p, q } = w.bodyPose(c.body); return [...p, ...q].join(','); }).join(';')); }
    return trace;
  };
  const a = run(-1);
  assert.deepEqual(run(-1), a);
  assert.deepEqual(run(9), a);
});

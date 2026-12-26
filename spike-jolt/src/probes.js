// The faults Rapier 0.21 has shown us, asked of every engine alike.
import { groundMesh, dynamicBoxes } from '../../spike-physics/web/src/sim/level.js';
const f = (x, n = 1) => +x.toFixed(n), WALK = 1.4;
const floor = (s, size = 100, thick = 1) => s.body('fixed', { shape: 'box', size: [size, thick, size] }, { p: [0, -thick / 2, 0] });

export const probes = {
  /** AB-L-0347: she stands on a box floor for a second, then walks for a second (1.4 m); from 13 heights a little off the ground. */
  sink(make) {
    const out = {};
    for (const size of [4, 40, 400]) {
      let lowest = Infinity, least = Infinity, sunk = 0, stuck = 0;
      for (let i = 0; i < 13; i++) { const s = make(); floor(s, size, 0.2); const her = s.walker([0, 0.8 + i * 0.005, 0]); let low = Infinity; for (let k = 0; k < 60; k++) { her.move(0, 0); s.step(); low = Math.min(low, her.feet); } const x = her.at[0]; for (let k = 0; k < 60; k++) { her.move(WALK, 0); s.step(); } const went = her.at[0] - x; if (low < -0.01) sunk++; if (went < 1.2) stuck++; lowest = Math.min(lowest, low); least = Math.min(least, went); s.free(); }
      out[`${size} m floor`] = { sunkOver1cm: `${sunk} of 13`, stuck: `${stuck} of 13`, lowestFeetMm: f(lowest * 1000), leastWalkedOf1_4m: f(least, 3) };
    }
    return out;
  },
  /** AB-A-0423: the shop's thin shut door, from 272 starting places and speeds. */
  door(make) {
    let lifted = 0, through = 0, highest = 0, tries = 0;
    for (let i = -8; i <= 8; i++) for (const z of [2, 1.5, 1, 0.8]) for (const speed of [1.4, 1.5, 2, 4]) {
      const s = make(); floor(s); s.body('kinematic', { shape: 'box', size: [0.978, 2.218, 0.044], p: [-0.489, 1.117, 0.022] }); const her = s.walker([i * 0.05, 0.825, z]); let top = 0;
      for (let k = 0; k < 240; k++) { her.move(0, -speed); s.step(); top = Math.max(top, her.feet); }
      tries++; if (top > 0.05) lifted++; highest = Math.max(highest, top); if (Math.abs(i * 0.05 + 0.489) < 0.489 && her.at[2] < 0.3) through++; s.free();
    }
    return { tries, lifted, through, highestCm: f(highest * 100) };
  },
  /** A real step still lifts her; one of half a metre doesn't. */
  steps(make) {
    const out = {};
    for (const h of [0.1, 0.18, 0.3, 0.5]) { const s = make(); floor(s); s.body('fixed', { shape: 'box', size: [3, h, 3] }, { p: [0, h / 2, 2.5] }); const her = s.walker([0, 0.825, 0]); for (let k = 0; k < 120; k++) { her.move(0, WALK); s.step(); } out[`${h * 100} cm`] = { feetCm: f(her.feet * 100), z: f(her.at[2], 2) }; s.free(); }
    return out;
  },
  /** AB-A-0434: what she shoves along in three seconds. */
  push(make) {
    const out = {};
    for (const [name, mass, size] of [['crate of 9 kg', 9, 0.5], ['block of 900 kg', 900, 1]]) { const s = make(); floor(s); const b = s.body('dynamic', { shape: 'box', size: [size, size, size] }, { p: [0, size / 2 + 0.001, 1.2], mass }), her = s.walker([0, 0.825, 0]); for (let k = 0; k < 180; k++) { her.move(0, WALK); s.step(); } out[name] = `${f((s.pos(b)[2] - 1.2) * 100)} cm`; s.free(); }
    for (const [name, from, vx, vz, axis] of [['parked van from behind', [0, 0.825, -3], 0, WALK, 2], ['parked van from the side', [-2.5, 0.825, 0], WALK, 0, 0]]) { const s = make(); floor(s); const v = s.van(); for (let k = 0; k < 90; k++) { v.parked(); s.step(); } const was = s.pos(v.body), her = s.walker(from); for (let k = 0; k < 240; k++) { v.parked(); her.move(vx, vz); s.step(); } out[name] = `${f((s.pos(v.body)[axis] - was[axis]) * 100)} cm (stands at ${f(was[1], 2)} m)`; s.free(); }
    return out;
  },
  /** AB-A-0437: a round cup put exactly on a round table's top. */
  cup(make) {
    const out = {}; let a = 7; const rand = () => (a = (Math.imul(a, 1103515245) + 12345) >>> 0) / 4294967296;
    const places = []; while (places.length < 60) { const x = rand() * 0.66 - 0.33, z = rand() * 0.66 - 0.33; if (x * x + z * z < 0.33 * 0.33) places.push([x, z]); }
    for (const [radius, height] of [[0.02, 0.06], [0.04, 0.06], [0.02, 0.2]]) for (const gap of [0, 1e-4, -1e-3]) { let fell = 0, off = 0; for (const [x, z] of places) { const s = make(), top = 0.7326 + 0.015; s.body('fixed', { shape: 'cylinder', radius: 0.4, height: 0.03 }, { p: [1.02, 0.7326, 0.5] }); const cup = s.body('dynamic', { shape: 'cylinder', radius, height }, { p: [1.02 + x, top + height / 2 + gap, 0.5 + z] }); for (let k = 0; k < 240; k++) s.step(); const y = s.pos(cup)[1]; if (y < 0.7) fell++; else if (Math.abs(y - top - height / 2) > 0.005) off++; s.free(); } out[`cup ${radius * 200} x ${height * 100} cm, gap ${gap * 1000} mm`] = `${fell} of 60 fall through${off ? `, ${off} not standing` : ''}`; }
    return out;
  },
  /** The spike's 300 boxes: what a step costs, and when they come to rest. */
  pile(make) {
    const run = (n) => { const s = make(), g = groundMesh(), ms = []; s.body('fixed', { shape: 'trimesh', vertices: g.vertices, indices: g.indices }); for (const b of dynamicBoxes(300)) s.body('dynamic', { shape: 'box', size: [b.half.x * 2, b.half.y * 2, b.half.z * 2] }, { p: [b.pos.x, b.pos.y, b.pos.z] }); const awake = {}; for (let k = 0; k < n; k++) { const t = performance.now(); s.step(); ms.push(performance.now() - t); if ((k + 1) % 300 === 0) awake[k + 1] = s.awake(); } s.free(); return { ms, awake }; };
    run(120); const { ms, awake } = run(1800), mean = (a) => f(a.reduce((x, y) => x + y, 0) / a.length, 3); return { firstSecondMs: mean(ms.slice(0, 60)), first600Ms: mean(ms.slice(0, 600)), last600Ms: mean(ms.slice(1200)), awake };
  },
  /** AB-L-0382: a chest's lid of 3 kg on a hinge at its back edge, moved by the hinge's motor against gravity. */
  lid(make) {
    const out = {};
    for (const [name, strong] of [['soft motor', false], ['strong motor', true]]) for (const [what, target] of [['told to stay shut', 0], ['told to open to 97 deg', -1.7]]) { const s = make(), l = s.lid(strong, target); let far = 0; for (let k = 0; k < 240; k++) { s.step(); far = Math.min(far, l.angle()); } out[`${name}, ${what}`] = `at ${f(-l.angle() * 57.29578, 0)} deg after 4 s (widest ${f(-far * 57.29578, 0)})`; s.free(); }
    return out;
  },
};

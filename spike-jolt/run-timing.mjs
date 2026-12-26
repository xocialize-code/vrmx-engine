// What a step costs: the spike's level with 300 boxes, in turns (engine, Jolt, engine, ...), the best of the rounds, since other
// work on the machine only ever makes a round slower. node run-timing.mjs [rounds]
import { cpus, loadavg } from 'node:os'; import { stages } from './src/engines.js'; import { groundMesh, dynamicBoxes, fixedBoxes } from '../spike-physics/web/src/sim/level.js';
const full = (h) => [h.x * 2, h.y * 2, h.z * 2], arr = (p) => [p.x, p.y, p.z], rounds = Number(process.argv[2] ?? 9), best = {}, load0 = loadavg()[0];
function once(name) {
  const s = stages[name](), g = groundMesh(), ms = []; s.body('fixed', { shape: 'trimesh', vertices: g.vertices, indices: g.indices }); for (const b of fixedBoxes()) if (b.rot.x === 0) s.body('fixed', { shape: 'box', size: full(b.half) }, { p: arr(b.pos) });
  for (const b of dynamicBoxes(300)) s.body('dynamic', { shape: 'box', size: full(b.half) }, { p: arr(b.pos) });
  for (let k = 0; k < 600; k++) { const t = performance.now(); s.step(); ms.push(performance.now() - t); } const awake = s.awake(); s.free(); const m = (a, b) => ms.slice(a, b).reduce((x, y) => x + y, 0) / (b - a); return { allAwake: m(0, 60), secondFive: m(240, 300), whole600: m(0, 600), awake };
}
const NAMES = ['engine', 'jolt', 'jolt, sleeps below 0.1 m/s', 'jolt, sleeps below 0.3 m/s']; for (const n of NAMES) once(n); for (let r = 0; r < rounds; r++) for (const n of NAMES) { const o = once(n), b = best[n] ??= { ...o }; for (const k of ['allAwake', 'secondFive', 'whole600']) b[k] = Math.min(b[k], o[k]); }
for (const b of Object.values(best)) for (const k in b) b[k] = +b[k].toFixed(3);
console.log(JSON.stringify({ msPerStep: best, rounds, node: process.version, cpu: cpus()[0].model, loadAtStart: +load0.toFixed(1), loadAtEnd: +loadavg()[0].toFixed(1) }, null, 1));

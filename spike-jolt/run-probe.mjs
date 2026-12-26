// node run-probe.mjs <probe> <stage>
import { probes } from './src/probes.js'; import { stages } from './src/engines.js';
const [, , p, s] = process.argv; console.log(JSON.stringify({ probe: p, stage: s, result: probes[p](stages[s]) }));

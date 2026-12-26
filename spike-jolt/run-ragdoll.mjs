// node run-ragdoll.mjs falls|powered <stage>
import { falls, powered } from './src/ragdoll.js'; const [, , what, name] = process.argv;
console.log(JSON.stringify({ probe: `ragdoll ${what}`, stage: name, result: what === 'falls' ? falls(name) : [2, 4, 8].map((hz) => powered(name, hz)) }));

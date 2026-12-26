import initJolt from 'jolt-physics'; import { gate } from './src/determinism.js';
const J = await initJolt(); console.log(JSON.stringify({ runtime: `Node ${process.version} (V8 ${process.versions.v8})`, build: 'jolt-physics 1.1.2 wasm-compat', ...gate(J, () => performance.now()) }, null, 1));

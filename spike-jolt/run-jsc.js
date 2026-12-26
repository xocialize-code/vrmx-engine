// JavaScriptCore's own shell, the engine inside WKWebView, on the very same build as Node: jsc -m run-jsc.js (from this folder)
globalThis.console ??= { log: print, warn: print, error: print };
globalThis.URL ??= class { constructor(a, b) { this.href = String(a); } };
const { default: initJolt } = await import('./node_modules/jolt-physics/dist/jolt-physics.wasm-compat.js'); const { gate } = await import('./src/determinism.js');
const J = await initJolt();
print(JSON.stringify({ runtime: 'jsc (system JavaScriptCore)', build: 'jolt-physics 1.1.2 wasm-compat', ...gate(J, () => performance.now()) }, null, 1));

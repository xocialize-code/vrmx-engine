// M4 W0 (AB-T-0572) in Node: the backend choice, the query switch, and one test per WebGPU gotcha W0 covers
// (AB-T-0554's gotcha 1, the node frame per offline frame, and gotcha 6, the warm-up renderer), plus the room
// environment's PMREM, the drawing-buffer size and three-vrm's MToonNodeMaterial. Node has no WebGPU, so the renderer is a
// stand-in for three/webgpu's that keeps the parts the host touches; the canary tests read three r188 itself, so a
// three upgrade that moves what the workarounds lean on fails here. Real WebGPU: the playground (apps/playground,
// ?renderer=webgpu) in Chromium and WKWebView.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree } from '@vrmxg/core';
import { installCameras } from '@vrmxg/camera';
import { RenderHost, backendFromQuery, resolveBackend, webgpuAvailable, warmUpWebGPU } from '@vrmxg/render';

installPortableMath();

/**
 * A stand-in three/webgpu: WebGPURenderer with what the host touches, PMREMGenerator; every construction logged.
 * `fallsBack(id)`: renderer `id` lands on three's WebGL2 fallback in init(); `initThrows(id)`: its init() rejects.
 */
function fakeWebGPU({ fallsBack = (id) => false, initThrows = (id) => false } = {}) {
  const log = [];
  class NodeFrame { constructor() { this.frameId = 0; } update() { this.frameId++; } }
  class WebGPURenderer {
    constructor(opts = {}) {
      this.isWebGPURenderer = true; this.opts = opts; this._initialized = false; this._nodes = null;
      this.shadowMap = { enabled: false }; this.toneMapping = 0; this.toneMappingExposure = 1;
      this.size = [300, 150]; this.pixelRatio = 1; this.drawn = []; this.id = log.filter((e) => e.startsWith('renderer')).length;
      log.push(`renderer ${this.id}${opts.canvas ? ' (canvas)' : ''}`);
    }
    async init() {
      if (initThrows(this.id)) { log.push(`init ${this.id} failed`); throw new Error('device lost'); }
      this._nodes = { nodeFrame: new NodeFrame() }; this._initialized = true;
      this.backend = fallsBack(this.id) ? { isWebGLBackend: true } : { isWebGPUBackend: true };
      log.push(`init ${this.id}${fallsBack(this.id) ? ' (WebGL2 fallback)' : ''}`); return this;
    }
    setPixelRatio(r) { this.pixelRatio = r; }
    setSize(w, h) { this.size = [w, h]; }
    getDrawingBufferSize(v) { return v.set(Math.floor(this.size[0] * this.pixelRatio), Math.floor(this.size[1] * this.pixelRatio)); }
    render(scene, camera) { scene.updateMatrixWorld(); camera.updateMatrixWorld?.(); this.drawn.push(this._nodes.nodeFrame.frameId); }
    dispose() { this.disposed = true; }
  }
  class PMREMGenerator {
    constructor(renderer) { this.renderer = renderer; log.push(`pmrem ${renderer.id}`); }
    fromScene(scene, sigma) { return { texture: { isTexture: true, pmremOf: this.renderer.id, sigma, dispose() {} } }; }
    dispose() {}
  }
  return { log, module: { WebGPURenderer, PMREMGenerator } };
}

const gpuNavigator = (adapter = {}) => ({ gpu: { requestAdapter: async () => adapter } });
const noGpu = {};

function cafeTree() {
  const tree = new SceneTree({ registry: m0Registry(), seed: 1 });
  installCameras(tree);
  tree.instantiate({
    format: 'vrmxs', version: 1, id: 'w0',
    nodes: [
      { id: 'root', type: 'Node3D' },
      { id: 'env', type: 'Environment', parent: 'root', props: { environment: 'room' } },
      { id: 'sun', type: 'DirectionalLight', parent: 'root', props: { castShadow: true } },
      { id: 'cam', type: 'Camera', parent: 'root', transform: { p: [0, 1.5, 4] } },
    ],
  });
  return tree;
}

// ---------------------------------------------------------------- what loads on demand (AB-A-0335)

test('AB-A-0335: the host imports neither three.quarks nor the post stack; both load when used', () => {
  const src = (f) => fs.readFileSync(fileURLToPath(new URL(`../src/${f}`, import.meta.url)), 'utf8');
  const statics = (text) => [...text.matchAll(/^import\s[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1]);
  for (const f of ['host.js', 'backend.js', 'views.js', 'debug.js', 'interpolate.js', 'index.js']) {
    const bad = statics(src(f)).filter((m) => /^three\.quarks|^@vrmxg\/particles|^@vrmxg\/post($|\/tsl)|^postprocessing/.test(m));
    assert.deepEqual(bad, [], `${f} imports ${bad.join(', ')} statically`);
  }
  assert.match(src('host.js'), /from '@vrmxg\/post\/views'/, 'split screen takes renderViews from the light subpath');
});

test('AB-A-0335: a tree with particles on a host that hasn\'t loaded its particle renderer holds its steps until it has', async () => {
  const { particleRenderers, installParticles } = await import('@vrmxg/particles');
  const quarksGL = await import('three.quarks');
  let release;
  const gate = new Promise((r) => { release = r; });
  const later = async () => { await gate; return particleRenderers.webgl(); };
  const slow = { webgl: later, webgpu: later };
  const drawn = [];
  const host = new RenderHost({ renderer: { setPixelRatio() {}, shadowMap: {}, render: () => drawn.push(svc.batch?.constructor ?? null), dispose() {} } });
  host.particleRenderer = undefined; // a stand-in draws none; this one stands in for a real host that hasn't loaded its class
  const load = host.loadParticleRenderer.bind(host);
  host.loadParticleRenderer = () => load(slow); // the service passes particleRenderers; this one waits on the gate
  const tree = cafeTree();
  const svc = installParticles(tree);
  host.attach(tree);
  assert.equal(svc.batch, null, 'no batch yet');
  assert.equal(tree.step(), false, 'the step waits for the batch (core\'s holds)');
  const frame = host.frameAt(3, 1); // an offline frame waits too: no frame is drawn without the batch
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(drawn.length, 0);
  release();
  await frame;
  assert.equal(host.particleRenderer, quarksGL.BatchedRenderer);
  assert.equal(svc.batch?.constructor, quarksGL.BatchedRenderer);
  assert.deepEqual(drawn, [quarksGL.BatchedRenderer], 'drawn once, with the batch');
  assert.equal(tree.clock.step, 3);
  assert.equal(svc.holds(), false);
  // a host made with a class, and a stand-in, resolve with it at once; without the loaders a host can't load one
  assert.equal(await new RenderHost({ renderer: { setPixelRatio() {}, shadowMap: {}, render() {}, dispose() {} } }).loadParticleRenderer(particleRenderers), null);
  const bare = new RenderHost({ renderer: { isWebGLRenderer: true, setPixelRatio() {}, shadowMap: {}, render() {}, dispose() {}, getContext: () => ({}) } });
  await assert.rejects(bare.loadParticleRenderer(), /particleRenderers/);
  assert.equal(bare.particleRenderer, undefined, 'a refused load leaves it to load later');
});

test('AB-A-0335: warmUp compiles through a camera with every layer on, then draws once where nobody sees it', async () => {
  const { module } = fakeWebGPU();
  const host = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module, canvas: {} });
  const tree = cafeTree();
  host.attach(tree);
  const r = host.renderer, calls = [];
  let target = null;
  const THREE = await import('three');
  r.compileAsync = async (object, camera, targetScene) => { calls.push({ kind: 'compile', object, mask: camera.layers.mask, targetScene, same: camera === host.cameraNode()?.camera, lens: camera, at: camera.getWorldPosition(new THREE.Vector3()).toArray(), projection: camera.projectionMatrix.toArray() }); };
  r.getRenderTarget = () => target;
  r.setRenderTarget = (t) => { target = t; };
  const render = r.render.bind(r);
  let pending = null;
  const frameIds = [];
  r.render = (scene, camera) => {
    frameIds.push(r._nodes.nodeFrame.frameId);
    const sun = scene.getObjectByProperty('isDirectionalLight', true);
    pending = sun?.shadow.needsUpdate ?? null;
    calls.push({ kind: 'draw', mask: camera.layers.mask, target, has: (o) => o.parent === scene, hadModel: scene.children.includes(model) });
    render(scene, camera);
    if (sun) sun.shadow.needsUpdate = false; // as three's shadow pass does once it has drawn the map
  };
  const view = host.cameraNode().camera;
  view.layers.set(0); // the view sees layer 0 only
  const model = new (await import('three')).Object3D(); model.layers.set(1); // a model kept on a hidden layer
  const res = await host.warmUp(model);
  assert.equal(res.skipped, undefined);
  const [compile, draw] = calls;
  assert.equal(compile.kind, 'compile');
  assert.equal(compile.mask >>> 0, 0xffffffff, 'compileAsync takes every layer');
  assert.equal(compile.same, false, 'through a copy: the view camera keeps its layers while compileAsync awaits');
  // where the view camera is (a Camera node's three camera is the node's child: a bare clone would sit at the origin)
  const viewAt = view.getWorldPosition(new THREE.Vector3()).toArray();
  assert.ok(Math.hypot(viewAt[0], viewAt[1], viewAt[2]) > 1, 'the cafe camera is away from the origin');
  assert.deepEqual(compile.at.map((v) => +v.toFixed(6)), viewAt.map((v) => +v.toFixed(6)), 'the compile camera sits where the view camera is');
  assert.deepEqual(compile.projection, view.projectionMatrix.toArray(), 'with its projection');
  assert.ok(r._nodes.nodeFrame.frameId > frameIds[0], 'the node frame moved on after the hidden draw: the next frame draws its own shadows and passes');
  assert.equal(compile.targetScene, host.scene, 'a model outside the scene compiles with its lights');
  assert.equal(draw.kind, 'draw');
  assert.equal(draw.mask >>> 0, 0xffffffff, 'the draw nobody sees takes every layer too');
  assert.ok(draw.target?.isRenderTarget, 'into a throwaway target, not the canvas');
  assert.equal(draw.target.samples, r.samples ?? 0);
  assert.equal(view.layers.mask, 1, 'the view camera\'s layers are as they were');
  assert.equal(target, null, 'the renderer draws to the canvas again');
  assert.equal(model.parent, null, 'the model was in the scene for the draw only');
  assert.equal(draw.hadModel, true, 'the model is in the scene for the draw');
  const sun = host.scene.getObjectByProperty('isDirectionalLight', true);
  assert.ok(sun, 'the cafe tree\'s sun is in the host\'s scene');
  assert.equal(sun.shadow.needsUpdate, pending, 'a pending shadow update the draw used is pending again');
  // the whole scene: no target scene; draw: false stops after the compile; a stand-in, or a lost host, does nothing
  calls.length = 0;
  await host.warmUp(undefined, { draw: false });
  assert.deepEqual(calls.map((c) => [c.kind, c.object === host.scene, c.targetScene]), [['compile', true, null]]);
  assert.equal(calls[0].lens, compile.lens, 'one compile camera per host (three keys render objects by camera)');
  const standIn = new RenderHost({ renderer: { setPixelRatio() {}, shadowMap: {}, render() {}, dispose() {} } });
  assert.deepEqual(await standIn.warmUp(), { ms: 0, skipped: true });
  host.lost = { api: 'WebGPU', reason: null, message: 'gone' };
  calls.length = 0;
  assert.equal((await host.warmUp()).skipped, true);
  assert.equal(calls.length, 0);
});

test('AB-A-0335: on WebGL through the post stack, warmUp compiles for the composer\'s input buffer (and skips before it exists)', async () => {
  let target = null;
  const seen = [];
  const renderer = {
    isWebGLRenderer: true, setPixelRatio() {}, shadowMap: {}, render() {}, dispose() {}, getContext: () => ({ drawingBufferWidth: 1, drawingBufferHeight: 1 }),
    getRenderTarget: () => target, setRenderTarget: (t) => { target = t; },
    compileAsync: (object, camera) => { seen.push(target); return Promise.resolve(); }, // WebGLRenderer.compile runs before the promise
  };
  const host = new RenderHost({ renderer });
  host.setPost = () => {};
  host.post = { active: true, composer: null };
  assert.equal((await host.warmUp()).skipped, true, 'no composer yet: nothing to compile against');
  assert.equal(seen.length, 0);
  const inputBuffer = { isWebGLRenderTarget: true };
  host.post.composer = { inputBuffer };
  const res = await host.warmUp();
  assert.equal(res.skipped, undefined);
  assert.deepEqual(seen, [inputBuffer], 'compiled with the input buffer bound (programs keyed linear, as the RenderPass draws)');
  assert.equal(target, null, 'and the canvas bound again');
  host.post = null;
  await host.warmUp();
  assert.deepEqual(seen, [inputBuffer, null], 'without post: for the canvas');
});

// ---------------------------------------------------------------- the backend choice

test('the ?renderer= switch: webgpu, webgl, auto; anything else is the app\'s default (auto since M4 W3)', () => {
  assert.equal(backendFromQuery('?renderer=webgpu'), 'webgpu');
  assert.equal(backendFromQuery('?renderer=webgl&x=1'), 'webgl');
  assert.equal(backendFromQuery(new URLSearchParams('renderer=auto')), 'auto');
  assert.equal(backendFromQuery('?renderer=vulkan'), 'auto');
  assert.equal(backendFromQuery(''), 'auto');
  assert.equal(backendFromQuery(undefined, 'webgl'), 'webgl');
});

test('auto takes WebGPU where navigator.gpu gives an adapter, and falls back to WebGL otherwise; a forced webgpu throws without it', async () => {
  assert.equal(await webgpuAvailable(gpuNavigator()), true);
  assert.equal(await webgpuAvailable(gpuNavigator(null)), false, 'navigator.gpu without an adapter');
  assert.equal(await webgpuAvailable({ gpu: { requestAdapter: async () => { throw new Error('lost'); } } }), false);
  assert.equal(await webgpuAvailable(noGpu), false);
  assert.equal(await resolveBackend('auto', { navigator: gpuNavigator() }), 'webgpu');
  assert.equal(await resolveBackend('auto', { navigator: noGpu }), 'webgl');
  assert.equal(await resolveBackend('auto', { navigator: gpuNavigator(null) }), 'webgl');
  assert.equal(await resolveBackend('webgl', { navigator: gpuNavigator() }), 'webgl');
  assert.equal(await resolveBackend('webgpu', { navigator: gpuNavigator() }), 'webgpu');
  await assert.rejects(resolveBackend('webgpu', { navigator: noGpu }), /no WebGPU/);
});

test('RenderHost.create on WebGPU: an initialised WebGPURenderer on the canvas, the patched MToonNodeMaterial for characters', async () => {
  const { module } = fakeWebGPU();
  const canvas = { id: 'view' };
  const host = await RenderHost.create({ backend: 'auto', navigator: gpuNavigator(), webgpu: module, canvas });
  assert.equal(host.backend, 'webgpu');
  assert.equal(host.renderer._initialized, true);
  assert.equal(host.renderer.opts.canvas, canvas);
  assert.equal(host.mtoonMaterial?.name, 'MToonNodeMaterial');
  // M4 W2: particles draw with three.quarks/webgpu's batch renderer (TSL); WebGL hosts keep three.quarks' own
  // AB-T-0590: through @vrmxg/particles/webgpu's subclass, which decodes particle colours per draw
  // AB-A-0335: loaded on demand, from @vrmxg/particles' particleRenderers (undefined until then)
  const quarksGPU = await import('three.quarks/webgpu'), quarksGL = await import('three.quarks'), particlesGPU = await import('@vrmxg/particles/webgpu');
  const { particleRenderers } = await import('@vrmxg/particles');
  assert.equal(host.particleRenderer, undefined, 'not loaded until asked for');
  assert.equal(await host.loadParticleRenderer(particleRenderers), particlesGPU.BatchedRenderer);
  assert.equal(host.particleRenderer, particlesGPU.BatchedRenderer);
  assert.ok(host.particleRenderer.prototype instanceof quarksGPU.WebGPUBatchedRenderer);
  const gl = new RenderHost({ renderer: { isWebGLRenderer: true, setPixelRatio() {}, shadowMap: {}, render() {}, dispose() {}, getContext: () => ({ drawingBufferWidth: 1, drawingBufferHeight: 1 }) } });
  assert.equal(gl.particleRenderer, undefined);
  assert.equal(await gl.loadParticleRenderer(particleRenderers), quarksGL.BatchedRenderer);
  assert.equal(new RenderHost({ renderer: { setPixelRatio() {}, shadowMap: {}, render() {}, dispose() {} } }).particleRenderer, null, 'a stand-in draws none');
  // a tree's services that draw get the host on attach (the particles service takes particleRenderer from it)
  const tree = cafeTree(), seen = [];
  tree.addService('drawsSomething', { attachHost: (h) => seen.push(h) });
  host.attach(tree); gl.attach(tree);
  assert.deepEqual(seen, [host, gl]);
  assert.equal(tree.renderHost, gl, 'the tree keeps its host, for a service installed later');
  gl.detach();
  assert.equal(tree.renderHost, null);
  // a WebGPURenderer handed over before init() is refused (render() would throw later, far from the cause)
  assert.throws(() => new RenderHost({ renderer: new module.WebGPURenderer() }), /await renderer.init\(\)/);
});

// ---------------------------------------------------------------- three's quiet WebGL2 fallback inside init()

const glStandIn = () => ({ isWebGLRenderer: true, setPixelRatio() {}, setSize() {}, shadowMap: {}, render() {}, dispose() {}, getContext: () => ({ drawingBufferWidth: 1, drawingBufferHeight: 1 }) });

test('WebGPU failing inside the warm-up\'s init(): a forced webgpu throws, auto makes a WebGL host before touching the canvas', async () => {
  const forced = fakeWebGPU({ fallsBack: () => true });
  await assert.rejects(RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: forced.module, canvas: {} }), /the warm-up renderer got three's WebGL2 fallback/);
  assert.deepEqual(forced.log, ['renderer 0', 'init 0 (WebGL2 fallback)', 'pmrem 0'], 'the view\'s renderer was never made');
  const auto = fakeWebGPU({ fallsBack: () => true });
  const host = await RenderHost.create({ backend: 'auto', navigator: gpuNavigator(), webgpu: auto.module, canvas: {}, fallbackRenderer: glStandIn() });
  assert.equal(host.backend, 'webgl');
  assert.equal(host.mtoonMaterial, null, 'characters keep the WebGL MToonMaterial');
  assert.ok(!auto.log.includes('renderer 1 (canvas)'));
});

test('WebGPU failing inside the view renderer\'s init(): a forced webgpu throws, auto falls back to WebGL; the renderer is disposed', async () => {
  const auto = fakeWebGPU({ fallsBack: (id) => id === 1 });
  await warmUpWebGPU({ webgpu: auto.module }); // id 0: WebGPU
  const view = new auto.module.WebGPURenderer(); // id 1: falls back in init()
  const host = await RenderHost.create({ backend: 'auto', navigator: gpuNavigator(), webgpu: auto.module, renderer: view, fallbackRenderer: glStandIn() });
  assert.equal(host.backend, 'webgl');
  assert.equal(view.disposed, true);
  const forced2 = fakeWebGPU({ fallsBack: (id) => id === 1 });
  await warmUpWebGPU({ webgpu: forced2.module });
  await assert.rejects(RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: forced2.module, renderer: new forced2.module.WebGPURenderer() }), /the view's renderer got three's WebGL2 fallback/);
});

test('a host made directly with a WebGPURenderer must have it on WebGPU, with webgpu and mtoonMaterial (no half-working host)', async () => {
  const { module } = fakeWebGPU({ fallsBack: (id) => id === 1 });
  const ok = new module.WebGPURenderer(); await ok.init();
  const gl2 = new module.WebGPURenderer(); await gl2.init();
  assert.throws(() => new RenderHost({ renderer: gl2, webgpu: module, mtoonMaterial: class {} }), /fell back to its WebGL2 backend/);
  assert.throws(() => new RenderHost({ renderer: ok }), /needs `webgpu`/);
  assert.throws(() => new RenderHost({ renderer: ok, webgpu: module }), /`mtoonMaterial`/);
  assert.throws(() => new RenderHost({ renderer: ok, mtoonMaterial: class {} }), /needs `webgpu`/);
  const host = new RenderHost({ renderer: ok, webgpu: module, mtoonMaterial: class {} });
  assert.equal(host.backend, 'webgpu');
});

test('a failed warm-up isn\'t cached: the next create tries again', async () => {
  let fail = true;
  const { log, module } = fakeWebGPU({ initThrows: () => fail });
  await assert.rejects(RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module }), /device lost/);
  fail = false;
  const host = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module });
  assert.equal(host.backend, 'webgpu');
  assert.deepEqual(log, ['renderer 0', 'init 0 failed', 'renderer 1', 'init 1', 'pmrem 1', 'renderer 2', 'init 2'], 'a second warm-up, then the view');
});

// ---------------------------------------------------------------- gotcha 6: the warm-up renderer

test('gotcha 6: one warm-up WebGPURenderer, initialised with a room PMREM, comes before the view\'s and every later renderer', async () => {
  const { log, module } = fakeWebGPU();
  const view = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module, canvas: {} });
  const exportA = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module });
  const exportB = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module });
  assert.deepEqual(log.slice(0, 3), ['renderer 0', 'init 0', 'pmrem 0'], 'the page\'s first renderer is the warm-up, with its PMREM, before anything else');
  assert.equal(log.filter((e) => e === 'pmrem 0').length, 1);
  assert.deepEqual(log.slice(3), ['renderer 1 (canvas)', 'init 1', 'renderer 2', 'init 2', 'renderer 3', 'init 3'], 'one warm-up per page, however many hosts follow');
  assert.deepEqual([view, exportA, exportB].map((h) => h.renderer.id), [1, 2, 3]);
  const warm = await warmUpWebGPU({ webgpu: module });
  assert.equal(warm.renderer.id, 0); assert.equal(warm.environment.pmremOf, 0);
  // an app may warm up itself at start; a host made after it doesn't warm up again
  const other = fakeWebGPU();
  await warmUpWebGPU({ webgpu: other.module });
  await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: other.module });
  assert.deepEqual(other.log, ['renderer 0', 'init 0', 'pmrem 0', 'renderer 1', 'init 1']);
});

test('gotcha 6: WebGL hosts never touch WebGPU (no warm-up, no three/webgpu)', async () => {
  const { log, module } = fakeWebGPU();
  const host = await RenderHost.create({ backend: 'auto', navigator: noGpu, webgpu: module, renderer: { setPixelRatio() {}, shadowMap: {}, render() {}, dispose() {} } });
  assert.equal(host.backend, 'stand-in');
  assert.deepEqual(log, []);
});

// ---------------------------------------------------------------- gotcha 1: the node frame per offline frame

test('gotcha 1: frameAt advances the node frame once before each offline frame; live frames leave it to three\'s rAF loop', async () => {
  const { module } = fakeWebGPU();
  const host = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module });
  const tree = cafeTree();
  host.attach(tree);
  const nf = host.renderer._nodes.nodeFrame;
  const before = nf.frameId;
  for (let f = 1; f <= 5; f++) await host.frameAt(f * 2, 0.5); // five offline frames, no yield to rAF in between
  assert.equal(nf.frameId, before + 5);
  assert.deepEqual(host.renderer.drawn, [1, 2, 3, 4, 5].map((k) => before + k), 'every offline frame draws under a node frame of its own (5 distinct, not 1)');
  host.render(1, false); host.frame(1 / 60);
  assert.equal(nf.frameId, before + 5, 'live play: three\'s own loop advances it (Renderer.render starts it)');
});

test('gotcha 1 on WebGL is a no-op, and a WebGPURenderer without the private node frame fails loudly', async () => {
  const gl = new RenderHost({ renderer: { isWebGLRenderer: true, setPixelRatio() {}, shadowMap: {}, render() {}, dispose() {}, getContext: () => ({ drawingBufferWidth: 1, drawingBufferHeight: 1 }) } });
  gl.advanceNodeFrame();
  const { module } = fakeWebGPU();
  const r = new module.WebGPURenderer(); await r.init(); delete r._nodes;
  const host = new RenderHost({ renderer: r, webgpu: module, mtoonMaterial: class {} });
  assert.throws(() => host.advanceNodeFrame(), /nodeFrame\.update is gone/);
});

test('canary: three r188 still advances nodeFrame by itself only in its own rAF loop, and the host can through renderer._nodes', async () => {
  const require = createRequire(import.meta.url);
  const threeDir = require.resolve('three').replace(/build\/three\.cjs$/, '');
  const pkg = JSON.parse(fs.readFileSync(`${threeDir}package.json`, 'utf8'));
  assert.equal(pkg.version, '0.188.0', 'three moved: recheck AB-T-0554 gotchas 1 and 6 (and every gotcha test) before bumping');
  const src = (p) => fs.readFileSync(`${threeDir}${p}`, 'utf8');
  const renderer = src('src/renderers/common/Renderer.js'), animation = src('src/renderers/common/Animation.js');
  assert.match(renderer, /this\._nodes = new NodeManager\(/, 'the host reaches renderer._nodes.nodeFrame');
  assert.match(animation, /requestAnimationFrame\( update \)[\s\S]*frameAutoUpdate === true \) \{\s*this\.updateFrame\(\)/, 'by itself, only the rAF loop advances nodeFrame');
  // r188's public call for an offline frame (mrdoob/three.js#35621): advanceNodeFrame can move to it. It also resets
  // renderer.info and resolves timestamps, which the host's own call doesn't
  assert.match(renderer, /\n\tupdateFrame\( deltaTime \) \{/);
  const { NodeFrame } = await import('three/webgpu');
  const nf = new NodeFrame(); const id = nf.frameId; nf.update();
  assert.equal(nf.frameId, id + 1);
});

// ---------------------------------------------------------------- the room environment and the drawing buffer

test('WebGPU\'s PMREM makes the room environment (it used to be null without WebGL), and the Environment uses it', async () => {
  const { log, module } = fakeWebGPU();
  const host = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module });
  host.attach(cafeTree());
  host.render(1, false);
  const env = host.scene.environment;
  assert.equal(env?.pmremOf, host.renderer.id, 'made by the view\'s renderer, with three/webgpu\'s PMREMGenerator');
  assert.equal(host.roomEnvironment(), env, 'once');
  assert.equal(log.filter((e) => e === `pmrem ${host.renderer.id}`).length, 1);
});

test('the post stack and the lens are sized from the drawing buffer on WebGPU (it has no GL context)', async () => {
  const { module } = fakeWebGPU();
  const sizes = [];
  const post = () => ({ setSize: (w, h) => sizes.push([w, h]), configure() {}, active: false, dispose() {} });
  const host = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module, post });
  host.renderer.setPixelRatio(2);
  host.resize(960, 540);
  assert.deepEqual(sizes, [[1920, 1080]]);
  assert.deepEqual(host.drawingBufferSize(), { width: 1920, height: 1080 });
  // WebGL keeps reading its context, exactly as before
  const gl = new RenderHost({ renderer: { isWebGLRenderer: true, setPixelRatio() {}, setSize() {}, shadowMap: {}, render() {}, dispose() {}, getContext: () => ({ drawingBufferWidth: 1279, drawingBufferHeight: 719 }) }, post });
  gl.resize(640, 360);
  assert.deepEqual(sizes.at(-1), [1279, 719]);
});

test('M4 W1: create({ post: { loadCube } }) makes the backend\'s own stack (TSL on WebGPU, pmndrs on WebGL), sized and lens-fed', async () => {
  const { module } = fakeWebGPU();
  const loadCube = async () => 'LUT_3D_SIZE 2';
  const gpu = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module, post: { loadCube } });
  assert.equal(gpu.post.constructor.name, 'TSLPostStack');
  assert.equal(typeof gpu.post.dofSource, 'function', 'the current camera\'s lens feeds its depth of field');
  assert.deepEqual(gpu.post.size.toArray(), [300, 150], 'sized from the drawing buffer when installed');
  const gl = await RenderHost.create({ backend: 'webgl', renderer: { isWebGLRenderer: true, toneMapping: 0, setPixelRatio() {}, setSize() {}, shadowMap: {}, render() {}, dispose() {}, getContext: () => ({ drawingBufferWidth: 640, drawingBufferHeight: 360 }) }, post: { loadCube } });
  assert.equal(gl.post.constructor.name, 'PostStack');
  assert.deepEqual(gl.post.size.toArray(), [640, 360]);
  // setPost replaces (and disposes) the stack, and the Environment configures the new one on the next update
  let disposed = false; gpu.post.dispose = () => { disposed = true; };
  const configured = [];
  const next = { configure: (p) => configured.push(p), setSize() {}, dispose() {}, active: false };
  gpu.attach(cafeTree());
  gpu.post.render = () => {};
  gpu.render(1, false);
  gpu.setPost(next);
  assert.equal(disposed, true);
  gpu.render(1, false);
  assert.equal(configured.length, 1, 'configured from the Environment on the next frame');
  // a factory still works as before: the host calls it with its renderer
  const made = { setSize() {}, configure() {}, dispose() {}, active: false };
  let calledWith = null;
  const viaFactory = await RenderHost.create({ backend: 'webgpu', navigator: gpuNavigator(), webgpu: module, post: (r) => { calledWith = r; return made; } });
  assert.equal(viaFactory.post, made);
  assert.equal(calledWith, viaFactory.renderer);
  // options on a stand-in host: no stack (there's no backend to make one for)
  const stand = await RenderHost.create({ backend: 'auto', navigator: noGpu, webgpu: module, renderer: { setPixelRatio() {}, shadowMap: {}, render() {}, dispose() {} }, post: { loadCube } });
  assert.equal(stand.post, null);
});

// ---------------------------------------------------------------- three-vrm's MToonNodeMaterial

test('three-vrm\'s MToonNodeMaterial loads and carries the fixes the engine used to patch in (AB-D-0274; upstream since 3.7.0)', async () => {
  const require = createRequire(import.meta.url);
  const cjs = require.resolve('@pixiv/three-vrm/nodes'); // the CommonJS build; the ES module is beside it
  const text = fs.readFileSync(cjs.replace(/index\.cjs$/, 'index.module.js'), 'utf8');
  // if a release changes one of these lines, compare the WebGL and WebGPU stills again before loosening it
  assert.match(text, /matcapUV\.mul\(vec2\d*\(1, -1\)\)/, 'matcap U not mirrored (pixiv/three-vrm#1904)');
  assert.match(text, /const viewDir = positionView\.normalize\(\)/, 'the rim\'s view direction per fragment (#1905)');
  assert.match(text, /mix\(vec3\(1\), BRDF_Lambert\(\{ diffuseColor: irradiance \}\), rimLightingMix\)/, 'ambient light in the rim lighting mix (#1906)');
  assert.match(text, /refUVAnimationMaskTexture\)\.context\([^\n]*\)\.b;/, 'the UV-animation mask reads B (#1907)');
  for (const { MToonNodeMaterial } of [await import('@pixiv/three-vrm/nodes'), require(cjs)]) assert.equal(new MToonNodeMaterial().isMToonNodeMaterial, true);
});

// ---------------------------------------------------------------- MToon's shadows in the toon shading (AB-T-0586, pixiv/three-vrm#1912)

/** MToonLightingModel.direct with a stand-in light node; what it hands getDiffuse (lightColor, and shading's inputs). */
async function directWith(lightNode, lightColor, context = {}) {
  const { MToonNodeMaterial } = await import('@pixiv/three-vrm/nodes');
  const { vec3 } = await import('three/tsl');
  const diffuse = [];
  new MToonNodeMaterial().setupLightingModel().direct({ lightDirection: vec3(0, 0, 1), lightColor, lightNode, reflectedLight: { directDiffuse: { addAssign: (n) => diffuse.push(n) }, directSpecular: { addAssign: () => {} } } }, { context });
  const inputs = (n) => (Array.isArray(n.rawInputs) ? n.rawInputs[0] : n.rawInputs);
  const call = inputs(diffuse[0]);
  return { lightColor: call.lightColor, shadow: inputs(call.shading).shadow };
}

test('MToonNodeMaterial: a shadowed MToon fragment keeps the full light and takes the shadow into its toon shading (shade colour, as GLSL)', async () => {
  const { float, vec3, uniform } = await import('three/tsl');
  const base = uniform(vec3(1, 0.9, 0.8)), shadowNode = float(0.25), shadowed = base.mul(shadowNode);
  const calls = [];
  // a light whose colour three has multiplied by the receiving object's shadow; setupDirect adds its attenuation
  const lightNode = { shadowNode, baseColorNode: base, colorNode: shadowed, setupDirect() { const c = this.colorNode.mul(0.5); calls.push({ colorNode: this.colorNode, lightColor: c }); return { lightColor: c }; } };
  const r = await directWith(lightNode, shadowed.mul(0.5));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].colorNode, base, 'the light colour re-derived from the unshadowed colour (attenuation, spot cone kept)');
  assert.equal(r.lightColor, calls[0].lightColor, 'the diffuse is lit by the unshadowed light');
  assert.equal(r.shadow, shadowNode, 'and the shadow goes into getShading, so a shadowed fragment mixes towards shadeColor');
  assert.equal(lightNode.colorNode, shadowed, 'the light node is left as three set it');
});

test('MToonNodeMaterial: a light that casts no shadow on this object (or a custom getShadow pass) is left as it was', async () => {
  const { float, vec3, uniform } = await import('three/tsl');
  const base = uniform(vec3(1, 1, 1));
  let called = 0;
  const setupDirect = () => { called++; return { lightColor: base }; };
  // castShadow on, but this object doesn't receive: three leaves colorNode at baseColorNode (shadowNode from another object)
  const noReceive = await directWith({ shadowNode: float(0.5), baseColorNode: base, colorNode: base, setupDirect }, base);
  assert.equal(noReceive.lightColor, base);
  assert.equal(noReceive.shadow.value, 1, 'shadow 1: the shading as before');
  const none = await directWith({ shadowNode: null, baseColorNode: base, colorNode: base, setupDirect }, base); // no shadow at all
  assert.equal(none.shadow.value, 1);
  const shadowed = base.mul(float(0.5));
  const custom = await directWith({ shadowNode: float(0.5), baseColorNode: base, colorNode: shadowed, setupDirect }, shadowed, { getShadow: () => shadowed });
  assert.equal(custom.lightColor, shadowed, 'a pass with its own getShadow keeps three\'s colour');
  assert.equal(called, 0);
});

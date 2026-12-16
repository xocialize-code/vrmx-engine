// A character on a plain stage, drawn by the engine's render host on either backend (?renderer=webgpu|webgl), for checks
// that need to see one: the runner (held.mjs) serves the character and its clips, steps the world and takes the stills.
// window.stage: { load(ref, { animations }), step(n), aim(shot), still(), tree, closet, character }.
import { Matrix4, Vector3 } from 'three';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree } from '@vrmxg/core';
import { installInput } from '@vrmxg/input';
import { installCharacters } from '@vrmxg/character';
import { installCameras } from '@vrmxg/camera';
import { installCloset } from '@vrmxg/closet';
import { loadRapier, installPhysics } from '@vrmxg/physics';
import { RenderHost, backendFromQuery } from '@vrmxg/render';
import { captureStill, encodePNG, toBase64 } from '@vrmxg/export';
import * as core from '@vrmxa-core/index.js';
import * as anim from '@vrmxa-core/anim/index.js';
import * as states from '@vrmxa-core/states/index.js';
import * as layers from '@vrmxa-core/layers/index.js';
import * as blush from '@vrmxa-core/edit/blush.js';
import { faceLandmarks } from '@vrmxa-core/edit/face.js';
import * as closetLib from '@vrmxa-core/closet/index.js';
import '../../apps/playground/src/sqljs.js';

installPortableMath();
const w = /** @type {any} */ (window), vrmxaCore = { ...core, ...anim, states, layers, edit: { ...blush, faceLandmarks } };
w.__errors = [];
const bytes = async (ref) => { const r = await fetch(`files/${ref}`); if (!r.ok) throw new Error(`${ref}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
const DOC = {
  format: 'vrmxs', version: 1, id: 'stage',
  nodes: [
    { id: 'env', type: 'Environment', props: { background: 'color', backgroundColor: '#e9e4dc', ambientIntensity: 0.5, environmentIntensity: 0.35 } },
    { id: 'sun', type: 'DirectionalLight', transform: { p: [1, 3, 3], q: [-0.342, 0.164, 0.06, 0.923] }, props: { intensity: 2.2 } },
    { id: 'floor', type: 'Collider', transform: { p: [0, -0.1, 0] }, props: { shape: 'box', size: [30, 0.2, 30] } },
    { id: 'cam', type: 'Camera', transform: { p: [0, 1.3, 3] }, props: { preset: 'fixed', fov: 30 } },
    { id: 'who', type: 'Character', asset: 'who' },
  ],
};

try {
  const host = await RenderHost.create({ canvas: document.querySelector('canvas'), backend: backendFromQuery(location.search), dprCap: 1 });
  host.resize(960, 720);
  const R = await loadRapier(), at = new Vector3();
  w.stage = {
    backend: host.backend, host,
    /** Put a character on the stage in place of the last one. */
    async load(ref, { animations = null } = {}) {
      const doc = { ...structuredClone(DOC), assets: [{ id: 'who', type: 'vrmxa', ref }] };
      const tree = new SceneTree({ registry: m0Registry(), seed: 1 });
      installInput(tree); installPhysics(tree, R); installCameras(tree);
      const lib = installCharacters(tree, { resolve: bytes, vrmxaCore, mtoonMaterial: host.mtoonMaterial });
      if (animations) {
        const anims = JSON.parse(new TextDecoder().decode(await bytes(animations))), clips = new Map();
        for (const c of anims.clips) clips.set(c.sha256, await bytes(c.file));
        lib.setAnimations(ref, { doc: anims, clips });
      }
      const closet = installCloset(tree, { vrmxaCore, closet: closetLib });
      await lib.prepare(doc); await closet.prepare(doc);
      tree.instantiate(doc);
      await closet.showWorn();
      host.attach(tree);
      Object.assign(w.stage, { tree, closet, character: tree.find('who') });
    },
    async step(n = 1) { for (let i = 0; i < n; i++) if (!w.stage.tree.step()) await w.stage.tree.settle(); await w.stage.tree.settle(); },
    /** The camera at `p`, looking at a point or at a humanoid bone plus an offset. */
    aim({ p, point, bone, offset = [0, 0, 0], fov = 30 }) {
      const cam = w.stage.tree.find('cam'), who = w.stage.character;
      who.object3d.updateWorldMatrix(true, true);
      if (bone) who.vrm.humanoid.getRawBoneNode(bone).getWorldPosition(at); else at.fromArray(point);
      at.x += offset[0]; at.y += offset[1]; at.z += offset[2];
      cam.props.fov = fov;
      const eye = new Vector3(...p);
      if (bone) eye.add(at);
      cam.object3d.position.copy(eye);
      cam.object3d.quaternion.setFromRotationMatrix(new Matrix4().lookAt(eye, at, new Vector3(0, 1, 0))); // a camera looks along its -Z
      cam.object3d.updateWorldMatrix(true, true);
    },
    /** What the host draws now: { png (base64), rgba } at 960 × 720. */
    async still() {
      const s = await captureStill(host, { width: 960, height: 720 });
      w.stage.last = s;
      return toBase64(await encodePNG(s));
    },
  };
} catch (e) { w.__errors.push(String(e?.stack ?? e)); document.getElementById('out').textContent = w.__errors.join('\n'); }
w.READY = true;

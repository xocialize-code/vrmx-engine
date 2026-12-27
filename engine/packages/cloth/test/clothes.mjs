// The cloth tests' world: the closet tests' Mira, in clothes that vrmx-core's outfit builder makes here (nothing is
// committed), with live cloth in it. Skips where the closet tests do.
import { Vector3 } from 'three';
import { installCloth, itemOf } from '../src/index.js';
import * as W from '../../closet/test/world.mjs';

export * from '../../closet/test/world.mjs';

const made = new Map();
/** A preset of the outfit builder as .vrmxw bytes, under the test id `n`. */
export async function clothes(preset, n, values = {}) {
  const key = `${preset} ${n} ${JSON.stringify(values)}`;
  if (!made.has(key)) made.set(key, (await W.outfit.outfitItem(W.spec, W.outfit.newRecipe(preset, { values }), { meta: W.META, id: W.uuid(n), name: preset })).bytes);
  return made.get(key);
}

/** Mira in these items, in the closet tests' scene with live cloth. `cloth`: what the game says; `props`: Mira's own. */
export async function world(bytes, { game = 'live', props = null, ...more } = {}) {
  let cloth = null;
  const w = await W.world(bytes, { ...more, props, services: (tree) => { if (game) cloth = installCloth(tree, { game }); } });
  return { ...w, cloth };
}

/** Mira's bundle wearing these items: [[preset, test id, values], …], the top first. */
export async function wearing(...items) {
  const closet = await Promise.all(items.map((i) => clothes(...i)));
  return W.mira({ closet, wear: items.map((i) => W.uuid(i[1])) });
}

/** Where a skinned mesh's points are now: every `rare`th of them. */
export function pointsNow(mesh, rare = 1) {
  const g = mesh.geometry.attributes, out = [];
  for (const b of new Set(mesh.skeleton.bones)) b.updateWorldMatrix(true, false); // after a step they aren't all up to date
  mesh.skeleton.update();
  for (let i = 0; i < g.position.count; i += rare) {
    const p = new Vector3().fromBufferAttribute(g.position, i).applyMatrix4(mesh.bindMatrix), q = new Vector3(), v = new Vector3(), M = mesh.skeleton.boneMatrices;
    for (let c = 0; c < 4; c++) {
      const w = g.skinWeight.getComponent(i, c), e = 16 * g.skinIndex.getComponent(i, c);
      if (w) q.add(v.set(M[e] * p.x + M[e + 4] * p.y + M[e + 8] * p.z + M[e + 12], M[e + 1] * p.x + M[e + 5] * p.y + M[e + 9] * p.z + M[e + 13], M[e + 2] * p.x + M[e + 6] * p.y + M[e + 10] * p.z + M[e + 14]).multiplyScalar(w));
    }
    out.push(q);
  }
  return out;
}
/** The mesh of the worn item with test id `n`. */
export const meshOf = (w, n) => { let m = null; w.mira.vrm.scene.traverse((o) => { if (o.isSkinnedMesh && itemOf(o) === W.uuid(n)) m ??= o; }); return m; };
/** How much longer than at rest the longest thread is. */
export function stretched(mesh) {
  const now = pointsNow(mesh), P = mesh.geometry.attributes.position, T = mesh.geometry.index.array, a = new Vector3(), b = new Vector3();
  let most = 0;
  for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) {
    const i = T[t + e], j = T[t + ((e + 1) % 3)], l = a.fromBufferAttribute(P, i).distanceTo(b.fromBufferAttribute(P, j));
    if (l > 0.004) most = Math.max(most, now[i].distanceTo(now[j]) / l);
  }
  return most;
}

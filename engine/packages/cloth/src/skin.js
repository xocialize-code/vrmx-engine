// Her skin and a garment's points as plain arrays: read from three's skinned meshes, with fewer triangles for the
// solver, and what lies nearest on it.
import { BufferAttribute, BufferGeometry, Triangle, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

/** Resolves when `fewer` can be called. */
export const simplifierReady = () => MeshoptSimplifier.ready;

/**
 * A skinned mesh's points as it was bound, and four bones each.
 * @param {import('three').SkinnedMesh} mesh
 * @returns {{ position: Float32Array, bone: Int32Array, weight: Float32Array }}
 */
export function pointsOf(mesh) {
  const { position: P, skinIndex: I, skinWeight: W } = /** @type {any} */ (mesh.geometry.attributes), n = P.count;
  const position = new Float32Array(3 * n), bone = new Int32Array(4 * n), weight = new Float32Array(4 * n), v = new Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(mesh.bindMatrix).toArray(position, 3 * i);
    let s = 0;
    for (let c = 0; c < 4; c++) { bone[4 * i + c] = I.getComponent(i, c); s += weight[4 * i + c] = W.getComponent(i, c); }
    if (s > 0) for (let c = 0; c < 4; c++) weight[4 * i + c] /= s;
  }
  return { position, bone, weight };
}

/** The bone that counts most for a point. */
export function mainBone({ bone, weight }, i) {
  let k = 4 * i;
  for (let c = 4 * i + 1; c < 4 * i + 4; c++) if (weight[c] > weight[k]) k = c;
  return bone[k];
}

/**
 * Fewer triangles by leaving points out, with points at the same place made one first.
 * @param {Float32Array} P @param {ArrayLike<number>} T @param {number} target how many triangles
 * @returns {{ ids: number[], index: Int32Array }} ids: the points that stay; index: triangles of their numbers
 */
export function fewer(P, T, target) {
  const n = P.length / 3, seen = new Map(), of = new Int32Array(n), first = [];
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P[3 * i] * 1e5)},${Math.round(P[3 * i + 1] * 1e5)},${Math.round(P[3 * i + 2] * 1e5)}`;
    let u = seen.get(k);
    if (u === undefined) { u = first.length; seen.set(k, u); first.push(i); }
    of[i] = u;
  }
  const U = new Float32Array(3 * first.length), F = [];
  first.forEach((i, u) => { for (let k = 0; k < 3; k++) U[3 * u + k] = P[3 * i + k]; });
  for (let t = 0; t < T.length; t += 3) {
    const a = of[T[t]], b = of[T[t + 1]], c = of[T[t + 2]];
    if (a !== b && b !== c && c !== a) F.push(a, b, c);
  }
  const kept = F.length <= 3 * target ? F : MeshoptSimplifier.simplify(Uint32Array.from(F), U, 3, 3 * target, 1)[0];
  const number = new Map(), ids = [], index = new Int32Array(kept.length);
  kept.forEach((u, k) => {
    let q = number.get(u);
    if (q === undefined) { q = ids.length; number.set(u, q); ids.push(first[u]); }
    index[k] = q;
  });
  return { ids, index };
}

/**
 * What lies nearest on a surface.
 * @param {Float32Array} P @param {ArrayLike<number>} T
 * @returns {(X: ArrayLike<number>, i: number) => { triangle: number, distance: number, lift: number, share: Vector3 }}
 *   lift: how far point i of X is along the way the surface faces there; share: the triangle's three shares under it
 */
export function nearestOn(P, T) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setIndex(Array.from(T));
  const tree = new MeshBVH(g, { indirect: true }), hit = /** @type {any} */ ({}), tri = new Triangle();
  const p = new Vector3(), n = new Vector3(), foot = new Vector3();
  return (X, i) => {
    p.fromArray(/** @type {any} */ (X), 3 * i);
    tree.closestPointToPoint(p, hit);
    const f = 3 * hit.faceIndex;
    tri.a.fromArray(P, 3 * T[f]); tri.b.fromArray(P, 3 * T[f + 1]); tri.c.fromArray(P, 3 * T[f + 2]);
    tri.getNormal(n);
    const lift = foot.copy(p).sub(hit.point).dot(n), share = new Vector3();
    tri.getBarycoord(foot.copy(p).addScaledVector(n, -lift), share);
    return { triangle: hit.faceIndex, distance: hit.distance, lift, share };
  };
}

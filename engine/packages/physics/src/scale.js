// Collision shapes follow a node's scale (VRMX-S §6, S2): physics bodies have no scale of their own, so a Model's and an
// Item's shapes are made in the size they stand in the scene. A scale of 1 leaves everything exactly as it was given.
import { Quaternion, Vector3 } from 'three';

const _s = new Vector3(), _q = new Quaternion(), _a = new Vector3();

/** A node's scale in the world as [x, y, z], or null when it has none (within rounding). @param {any} node */
export function worldScale(node) {
  node.object3d.updateWorldMatrix(true, false);
  node.object3d.getWorldScale(_s);
  return Math.abs(_s.x - 1) < 1e-6 && Math.abs(_s.y - 1) < 1e-6 && Math.abs(_s.z - 1) < 1e-6 ? null : [_s.x, _s.y, _s.z];
}

/**
 * A collider's spec in that scale: where it is, and how large. A box grows along its own sides; what is round takes the
 * larger of the two ways across (a scene may stretch a Model, never an Item).
 * @template {any} T @param {T} spec { shape, size | radius | height | vertices, p, q, … } @param {number[] | null} scale @returns {T}
 */
export function scaledSpec(spec, scale) {
  if (!scale) return spec;
  const c = /** @type {any} */ (spec), q = _q.fromArray(c.q ?? [0, 0, 0, 1]);
  // how much longer the scale makes each of the shape's own axes
  const k = [0, 1, 2].map((i) => { _a.set(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(q); return Math.hypot(_a.x * scale[0], _a.y * scale[1], _a.z * scale[2]); });
  const out = { ...c, p: scaledPoint(c.p ?? [0, 0, 0], scale) }, across = Math.max(k[0], k[2]);
  if (c.size) out.size = c.size.map((/** @type {number} */ v, /** @type {number} */ i) => v * k[i]);
  if (c.radius !== undefined) out.radius = c.radius * (c.shape === 'sphere' ? Math.max(...k) : across);
  if (c.height !== undefined) out.height = c.height * k[1];
  if (c.vertices) out.vertices = Float32Array.from(c.vertices, (v, i) => v * k[i % 3]);
  return out;
}
/** @param {number[]} p @param {number[] | null} scale */
export const scaledPoint = (p, scale) => (scale ? p.map((v, i) => v * scale[i]) : p);

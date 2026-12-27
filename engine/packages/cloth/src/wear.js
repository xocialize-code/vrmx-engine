// Live cloth on one body: what hangs from her hips, worked out from the finished meshes while the body loads, and a
// second skeleton and second weights for each of those meshes. Nothing in the file is changed: the garment's own bones,
// springs and weights stay beside, and it goes back to them at once.
import { Bone, BufferAttribute, BufferGeometry, Matrix4, Skeleton, Vector3 } from 'three';
import { closeToOneLeg, fabricOfAll, planTube, topOf } from './tube.js';
import { ClothMotion } from './motion.js';
import { fewer, mainBone, nearestOn, pointsOf, simplifierReady } from './skin.js';
import { solverModule } from './solver.js';
import { between } from './turns.js';

const HAND = /Hand|Thumb|Index|Middle|Ring|Little/, ARM = /UpperArm|LowerArm/, ANY_ARM = /Arm|Hand|Thumb|Index|Middle|Ring|Little/;
const NOT_LEANT_ON = /Arm|Hand|Thumb|Index|Middle|Ring|Little|Shoulder|Toes|Foot|neck|head/;
/** How many triangles her skin has for the cloth. */ const SKIN = 3000;
/** Round her there are so many directions; cloth with a gap of more than `GAP` of them isn't a tube. */ const SECTORS = 24, GAP = 3;
/** What isn't a tube goes with one it lies on: half its points are this close to it, metres. */ const LIES_ON = 0.03;
/** Moved further than this in a step, metres, she was set down somewhere else (as @vrmxg/render's Interpolator has it), unless she was as fast before. */
export const JUMP = 1;
/** Faster than this (metres a second), she takes the cloth's surroundings with her: it hangs in the wind of 12 m/s in a long fall or a fast car. */ const FASTEST = 12;
/** So far from its zero, metres, the solver still has places to a hundredth of a millimetre. */ const FAR = 128;

/** The worn item a mesh belongs to (vrmxa-core's mark: on the mesh, or on the group of a garment of several materials), or null. */
export function itemOf(o) {
  for (; o; o = o.parent) if (o.userData.vrmxaFit) return o.userData.vrmxaFit.item ?? null;
  return null;
}

const product = new Matrix4(), _m = new Matrix4(), nothing = new Matrix4();
const Base = /** @type {any} */ (Skeleton); // three itself is untyped here
/** The garment's own bones, then a matrix for each anchor, which no bone in the scene has. */
class ClothSkeleton extends Base {
  /** @param {Skeleton} own @param {number} anchors */
  constructor(own, anchors) {
    const none = new Bone();
    super([...own.bones, ...Array(anchors).fill(none)], [...own.boneInverses, ...Array(anchors).fill(nothing)]);
    this.own = own.bones.length;
    /** The matrices to draw: the last step's, or those between two steps. @type {Float32Array | null} */ this.shown = null;
    this.boneMatrices ??= new Float32Array(16 * this.bones.length);
  }

  update() {
    const M = this.boneMatrices;
    if (!this.shown) { super.update(); return; }
    for (let i = 0; i < this.own; i++) product.multiplyMatrices(this.bones[i].matrixWorld, this.boneInverses[i]).toArray(M, 16 * i);
    M.set(this.shown, 16 * this.own);
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

export class LiveCloth {
  /** @param {{ motion: ClothMotion, body: any, looks: any[], items: string[] }} o */
  constructor({ motion, body, looks, items }) {
    this.motion = motion; this.body = body; this.looks = looks;
    /** The worn items that move, by id. */ this.items = items;
    /** Whether the garments are drawn as cloth; false: on their own bones and springs, as they were loaded. */ this.on = false;
    /** The last step's matrices, to draw between it and this one; null: nothing to blend from. @type {Float32Array | null} */ this.before = null;
    this.shown = new Float32Array(motion.matrices.length);
    /**
     * Where the solver's zero is in the world. It has 32-bit numbers, too coarse for cloth some kilometres from the middle
     * of the world, so far away it counts from a place near her. @type {[number, number, number]}
     */
    this.origin = [0, 0, 0];
    /** Her bones' matrices, from that zero. */ this.bones = new Float32Array(16 * body.skeleton.bones.length);
  }

  /** What Skeleton.update() works out, from the solver's zero. */
  now() {
    const { bones, boneInverses } = this.body.skeleton, [x, y, z] = this.origin;
    for (let i = 0; i < bones.length; i++) {
      const e = _m.copy(bones[i].matrixWorld).elements;
      e[12] -= x; e[13] -= y; e[14] -= z;
      _m.multiply(boneInverses[i]).toArray(this.bones, 16 * i);
    }
    return this.bones;
  }

  /** Hung anew where she stands. Her world matrices are up to date. @param {number} floor @param {Vector3} hips where they are in the world */
  hang(floor, hips) {
    this.origin = [0, 0, 0];
    const by = this.farther(hips);
    if (by) this.origin = by;
    this.motion.floor(floor - this.origin[1]);
    this.motion.hang(this.now());
    this.before = null;
    this.wear(true);
    this.show(1);
  }

  /**
   * The next step. @param {number} dt @param {number} floor @param {Vector3} hips where they are now @param {Vector3} moved
   *   how far they came in this step
   */
  step(dt, floor, hips, moved) {
    if (!(dt > 0)) { this.before = null; return; } // she stands still in time
    (this.before ??= new Float32Array(this.motion.matrices.length)).set(this.motion.matrices);
    const far = moved.length(), most = FASTEST * dt;
    if (far > most) { // the zero goes with her as far as she is too fast, and the cloth with it
      const k = 1 - most / far, by = [moved.x * k, moved.y * k, moved.z * k];
      this.goTo(by);
    }
    const by = this.farther(hips);
    if (by) { this.motion.rebase(by); this.goTo(by); }
    if (far > JUMP) this.before = null; // nor is she drawn between two such steps
    this.motion.floor(floor - this.origin[1]);
    this.motion.step(this.now(), dt);
    this.show(1);
  }

  /** How far the zero has to go to be near her again (whole steps of FAR), or null. @returns {[number, number, number] | null} */
  farther(hips) {
    const d = [hips.x - this.origin[0], hips.y - this.origin[1], hips.z - this.origin[2]];
    if (d.every((v) => Math.abs(v) <= FAR)) return null;
    return /** @type {[number, number, number]} */ (d.map((v) => (Math.abs(v) > FAR ? FAR * Math.round(v / FAR) : 0)));
  }

  goTo(by) {
    for (let k = 0; k < 3; k++) {
      this.origin[k] += by[k];
      if (this.before) for (let e = 12 + k; e < this.before.length; e += 16) this.before[e] -= by[k];
    }
  }

  getState() { return { ...this.motion.getState(), origin: [...this.origin] }; }
  setState(s, floor) {
    this.origin = [s.origin[0], s.origin[1], s.origin[2]];
    this.motion.floor(floor - this.origin[1]);
    this.motion.setState(s, this.now());
    this.before = null;
    this.wear(true);
    this.show(1);
  }

  /** What the next picture shows: the last step (1), or so far on the way to it. Presentation only. */
  show(alpha) {
    const { matrices, tube } = this.motion, blend = alpha < 1 && this.before, away = this.origin.some((v) => v !== 0);
    if (blend) between(this.before, matrices, tube.at, alpha, this.shown); else if (away) this.shown.set(matrices);
    if (away) for (let k = 0; k < 3; k++) for (let e = 12 + k; e < this.shown.length; e += 16) this.shown[e] += this.origin[k];
    for (const l of this.looks) l.live.skeleton.shown = blend || away ? this.shown : matrices;
  }

  /** Draws the garments as cloth, or as they were loaded. */
  wear(on) {
    if (on) this.show(1);
    if (this.on === on) return;
    this.on = on;
    for (const { mesh, live, own } of this.looks) {
      const w = on ? live : own;
      mesh.skeleton = w.skeleton; mesh.geometry = w.geometry; mesh.frustumCulled = w.culled;
    }
  }

  /** Back to how they were loaded, for good. */
  dispose() {
    this.wear(false);
    for (const { live } of this.looks) { live.geometry.dispose(); live.skeleton.dispose(); }
  }
}

/**
 * Works out what of a body's clothes can move as cloth. Asynchronous and outside the simulation; the same body gives the
 * same cloth on every engine.
 * @param {any} vrm a parsed VRM, standing as it was loaded
 * @param {{ fabric?: { bend: number, weight: number } }} [o] fabric: fabricOf(), in place of what the garments say
 * @returns {Promise<LiveCloth | null>} null: nothing hangs from her hips
 */
export async function planCloth(vrm, { fabric } = {}) {
  const [module] = await Promise.all([solverModule(), simplifierReady()]);
  vrm.scene.updateWorldMatrix(true, true);
  /** @type {any} */ let body = null;
  /** @type {Map<string, any[]>} */ const worn = new Map();
  vrm.scene.traverse((o) => {
    if (!o.isSkinnedMesh || !o.geometry.index) return;
    if (/^Body/.test(o.name)) body ??= o;
    const item = itemOf(o);
    if (item) { if (!worn.has(item)) worn.set(item, []); worn.get(item).push(o); }
  });
  if (!body || !worn.size) return null;

  const raw = vrm.humanoid.humanBones, bones = new Map(Object.entries(raw).filter(([, b]) => b).map(([name, b]) => [/** @type {any} */ (b).node, name]));
  const human = (node) => { while (node && !bones.has(node)) node = node.parent; return node ? bones.get(node) : 'hips'; };
  body.skeleton.update();
  const rest = body.skeleton.boneMatrices.slice(), names = body.skeleton.bones.map(human), her = pointsOf(body);
  const legs = { hips: names.indexOf('hips'), left: names.indexOf('leftUpperLeg'), right: names.indexOf('rightUpperLeg') };
  if (legs.hips < 0 || legs.left < 0 || legs.right < 0) return null; // her skin doesn't follow her own legs
  const toScene = new Matrix4().copy(vrm.scene.matrixWorld).invert(), at = (bone) => new Vector3().setFromMatrixPosition(raw[bone].node.matrixWorld).applyMatrix4(toScene);
  const hipY = at('leftUpperLeg').y;

  const garments = [...worn].map(([item, meshes]) => garment(item, meshes, human)).filter((g) => g.lowest < topOf(hipY));
  if (!garments.length) return null;
  const small = smallSkin(her, body.geometry.index.array, names), surface = nearestOn(small.position, small.index);
  const hanging = whatHangs(garments, surface, hipY, at('hips'));
  if (!hanging.length) return null;
  fabric ??= fabricOfAll(hanging.map((g) => ({ ...g, stiffness: stiffnessIn(g) })));
  const tube = planTube(joined(hanging), hipY, fabric);
  if (!tube) return null;

  // the first two rows of anchors ride on her skin; the others are told where the garment's own weights would have them
  const m = tube.count, clear = new Float32Array(m), grips = { triangle: new Int32Array(tube.held), share: new Float32Array(4 * tube.held) };
  for (let a = 0; a < m; a++) {
    const h = surface(tube.at, a);
    clear[a] = h.lift;
    if (a < tube.held) { grips.triangle[a] = h.triangle; h.share.toArray(grips.share, 4 * a); grips.share[4 * a + 3] = h.lift; }
  }
  const middles = [], clearMiddles = [], mid = new Float32Array(3), T = tube.triangles;
  for (let t = 0; t < T.length; t += 6) { // one triangle of each square
    const c = [T[t], T[t + 1], T[t + 2]];
    if (c.every((a) => a < tube.held)) continue;
    for (let k = 0; k < 3; k++) mid[k] = (tube.at[3 * c[0] + k] + tube.at[3 * c[1] + k] + tube.at[3 * c[2] + k]) / 3;
    middles.push(...c);
    clearMiddles.push(surface(mid, 0).lift);
  }
  const lean = leanOf(tube, her, names), sides = new Float32Array(2 * m);
  for (let c = 0; c < 4 * m; c++) {
    const n = names[lean.bone[c]];
    if (/^left(Upper|Lower)Leg/.test(n)) sides[2 * (c >> 2)] += lean.weight[c];
    if (/^right(Upper|Lower)Leg/.test(n)) sides[2 * (c >> 2) + 1] += lean.weight[c];
  }
  const motion = new ClothMotion(module, { tube, body: small, rest, grips, clear, middles: Int32Array.from(middles), clearMiddles, lean, legs, sides });
  const looks = hanging.flatMap((g) => g.parts).filter((p) => tube.loose.subarray(p.from, p.from + p.count).some((l) => l > 0)).map((p) => lookOf(p, tube));
  return new LiveCloth({ motion, body, looks, items: hanging.map((g) => g.item) });
}

/** One worn item: its meshes as one, with the arm points marked. */
function garment(item, meshes, human) {
  const parts = meshes.map((mesh) => ({ mesh, ...pointsOf(mesh), names: mesh.skeleton.bones.map(human), from: 0, count: 0 }));
  const N = parts.reduce((s, p) => s + p.position.length / 3, 0), position = new Float32Array(3 * N), onArm = new Uint8Array(N), index = [];
  let from = 0, lowest = Infinity;
  for (const p of parts) {
    p.from = from; p.count = p.position.length / 3;
    position.set(p.position, 3 * from);
    for (const i of p.mesh.geometry.index.array) index.push(i + from);
    for (let i = 0; i < p.count; i++) {
      onArm[from + i] = ANY_ARM.test(p.names[mainBone(p, i)]) ? 1 : 0;
      if (!onArm[from + i]) lowest = Math.min(lowest, p.position[3 * i + 1]);
    }
    from += p.count;
  }
  return { item, parts, count: N, position, index, onArm, lowest, off: new Float32Array(N) };
}

/** How stiff the fabric at each point of an item is, from 0 to 1, or null: its material says so (`extras.vrmxaCloth`, VRMX-W §5). */
function stiffnessIn({ parts, count }) {
  const said = new Float64Array(count).fill(NaN);
  for (const p of parts) {
    const s = [p.mesh.material].flat()[0]?.userData?.vrmxaCloth?.stiffness; // (with an outline a mesh has two)
    if (Number.isFinite(s)) said.fill(Math.min(1, Math.max(0, s)), p.from, p.from + p.count);
  }
  return (i) => (said[i] === said[i] ? said[i] : null);
}

/** Several items as one cloth; each part's `from` becomes its place in it. */
function joined(garments) {
  const N = garments.reduce((s, g) => s + g.count, 0), position = new Float32Array(3 * N), onArm = new Uint8Array(N), off = new Float32Array(N), index = [];
  let from = 0;
  for (const g of garments) {
    position.set(g.position, 3 * from); onArm.set(g.onArm, from); off.set(g.off, from);
    for (const i of g.index) index.push(i + from);
    for (const p of g.parts) p.from += from;
    from += g.count;
  }
  return { position, index, onArm, off };
}

/**
 * The items that hang from her hips as cloth: what goes all round her there (a skirt, a dress, a long shirt over one), and
 * what lies on that (an apron). A tail, a sword's belt end or a coat that is open in front stays on its own bones.
 */
function whatHangs(garments, surface, hipY, hips) {
  const top = topOf(hipY), round = [], beside = [];
  for (const g of garments) {
    for (let i = 0; i < g.count; i++) g.off[i] = g.position[3 * i + 1] < hipY ? surface(g.position, i).distance : 1;
    const onLeg = closeToOneLeg(g.position, g.index, g.off, hipY), seen = new Uint8Array(SECTORS);
    g.points = [];
    for (let i = 0; i < g.count; i++) {
      if (g.onArm[i] || onLeg[i] || !(g.position[3 * i + 1] < top)) continue;
      g.points.push(i);
      const a = Math.atan2(g.position[3 * i + 2] - hips.z, g.position[3 * i] - hips.x) / (2 * Math.PI);
      seen[Math.floor((a - Math.floor(a)) * SECTORS) % SECTORS] = 1;
    }
    if (!g.points.length) continue;
    let gap = 0, widest = 0;
    for (let s = 0; s < 2 * SECTORS; s++) { gap = seen[s % SECTORS] ? 0 : gap + 1; widest = Math.max(widest, Math.min(gap, SECTORS)); }
    (widest <= GAP ? round : beside).push(g);
  }
  if (!round.length || !beside.length) return round;
  const cloth = joined(round.map((g) => ({ ...g, parts: [] }))), near = nearestOn(cloth.position, cloth.index);
  const on = beside.filter((g) => { const d = g.points.map((i) => near(g.position, i).distance).sort((x, y) => x - y); return d[d.length >> 1] < LIES_ON; });
  return garments.filter((g) => round.includes(g) || on.includes(g));
}

/** Her skin with fewer triangles, all points at one place made one; cloth rests on all of it but her arms and hands. */
function smallSkin(her, index, names) {
  const thin = fewer(her.position, index, SKIN), n = thin.ids.length;
  const position = new Float32Array(3 * n), bone = new Int32Array(4 * n), weight = new Float32Array(4 * n);
  thin.ids.forEach((i, k) => {
    for (let e = 0; e < 3; e++) position[3 * k + e] = her.position[3 * i + e];
    for (let e = 0; e < 4; e++) { bone[4 * k + e] = her.bone[4 * i + e]; weight[4 * k + e] = her.weight[4 * i + e]; }
  });
  const small = { position, bone, weight, index: thin.index, bones: names.length, solid: new Int32Array(thin.index.length / 3) };
  small.solid.forEach((_, t) => { const name = names[mainBone(small, thin.index[3 * t])]; small.solid[t] = HAND.test(name) || ARM.test(name) ? 0 : 1; });
  return small;
}

/** Which of her bones each anchor would follow without any cloth: a mean of the skin near it, so that what hangs before both legs goes with both. */
function leanOf(tube, her, names) {
  const m = tube.count, bone = new Int32Array(4 * m), weight = new Float32Array(4 * m), use = [];
  for (let i = 0; i < her.position.length / 3; i++) if (!NOT_LEANT_ON.test(names[mainBone(her, i)])) use.push(i);
  const d = new Float64Array(use.length);
  for (let a = 0; a < m; a++) {
    let least = Infinity;
    use.forEach((i, k) => {
      const x = her.position[3 * i] - tube.at[3 * a], y = her.position[3 * i + 1] - tube.at[3 * a + 1], z = her.position[3 * i + 2] - tube.at[3 * a + 2];
      d[k] = x * x + y * y + z * z;
      least = Math.min(least, d[k]);
    });
    const wide = least + 0.03 * 0.03, sum = new Map();
    use.forEach((i, k) => {
      const w = Math.exp((-3 * (d[k] - least)) / wide);
      if (w < 0.01) return;
      for (let c = 4 * i; c < 4 * i + 4; c++) if (her.weight[c] > 0) sum.set(her.bone[c], (sum.get(her.bone[c]) ?? 0) + w * her.weight[c]);
    });
    const four = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4), whole = four.reduce((s, x) => s + x[1], 0);
    four.forEach(([b, w], c) => { bone[4 * a + c] = b; weight[4 * a + c] = w / whole; });
  }
  return { bone, weight };
}

/**
 * A mesh's second look: its geometry with other weights (everything else is the same arrays), four bones a point again:
 * its own where the garment lies on her, anchors where it hangs, and the four that count most where it goes over.
 */
function lookOf(part, tube) {
  const { mesh } = part, own = mesh.skeleton.bones.length, n = part.count, index = new Uint16Array(4 * n), weight = new Float32Array(4 * n);
  for (let i = 0; i < n; i++) {
    const p = part.from + i, l = tube.loose[p], all = [];
    for (let c = 0; c < 4; c++) {
      if (l < 1 && part.weight[4 * i + c] > 0) all.push([part.bone[4 * i + c], (1 - l) * part.weight[4 * i + c]]);
      if (l > 0 && tube.follow.share[4 * p + c] > 1e-4) all.push([own + tube.follow.anchor[4 * p + c], l * tube.follow.share[4 * p + c]]);
    }
    all.sort((a, b) => b[1] - a[1]);
    const four = all.slice(0, 4), s = four.reduce((t, x) => t + x[1], 0) || 1;
    four.forEach(([b, w], c) => { index[4 * i + c] = b; weight[4 * i + c] = w / s; });
  }
  const was = mesh.geometry, geometry = new BufferGeometry();
  geometry.name = was.name;
  geometry.setIndex(was.index);
  for (const [name, a] of Object.entries(was.attributes)) geometry.setAttribute(name, a);
  geometry.setAttribute('skinIndex', new BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(weight, 4));
  geometry.morphAttributes = was.morphAttributes; geometry.morphTargetsRelative = was.morphTargetsRelative;
  for (const g of was.groups) geometry.addGroup(g.start, g.count, g.materialIndex);
  geometry.setDrawRange(was.drawRange.start, was.drawRange.count);
  return {
    mesh, own: { skeleton: mesh.skeleton, geometry: was, culled: mesh.frustumCulled },
    live: { skeleton: new ClothSkeleton(mesh.skeleton, tube.count), geometry, culled: false },
  };
}

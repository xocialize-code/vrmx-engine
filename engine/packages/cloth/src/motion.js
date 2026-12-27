// The net of anchors, moved on her skin by the solver (solver/solver.c), and turned into one matrix for each anchor.
// No three.js here: her bones' matrices in, the anchors' matrices out.
import { Turns } from './turns.js';

export const MOVE = Object.freeze({
  /** The solver takes 480 steps a second: eight in a simulation step. */
  rate: 480,
  /** Cloth keeps this far off her, metres; an anchor stands for the cloth between it and the next, so it keeps up to `room` more, but never more than it hung. */
  thin: 0.0015, room: 0.03,
  /** Where folds reach further in than that, an anchor keeps off as far as they do, up to this. */
  folds: 0.09,
  /** How far off an anchor still finds her skin: less, and a fast foot goes through before it is noticed. */
  feel: 0.08,
  /** Of the way out of her only this much a step (metres) gives an anchor speed; the rest just moves it, so nothing shoots out. */
  deepest: 0.01,
  /** How far behind the place its own weights give it an anchor may sink, beyond the way to her skin as it hung, and how much farther for each metre it went sideways. Keeps the cloth on its side of a leg that folds. */
  behind: 0.02, slope: 0.4,
  /** When a thigh is raised (a kick, sitting down) the cloth over it stays closer to where its own weights have it, or it splits round the leg: from the first of these angles on, and at the second it may stray no more than `close` metres. Walking stays under 30 degrees, a run under 50. */
  raised: [50, 90], close: 0.05,
  grip: 0.35, gravity: 9.81, air: 0.6,
  /** A garment is hung and left to settle for so many sixtieths of a second. */
  settle: 20,
});

/** The solver's arrays, in the order its at() has them. */
const ARRAYS = ['place', 'speed', 'free', 'thick', 'from', 'to', 'rest', 'taut', 'slack', 'hold', 'share', 'face', 'middle', 'room', 'want', 'stray', 'behind', 'tri', 'solid', 'bind', 'bone', 'skinBone', 'skinWeight'];

/**
 * @typedef {{ at: Float32Array, speed: Float32Array, turn: Float64Array }} NetState the anchors' places and speeds (four
 *   numbers each) and their turns: with her bones, all that the next step hangs on
 */

export class ClothMotion {
  /**
   * @param {WebAssembly.Module} module
   * @param {object} o
   * @param {import('./tube.js').Tube} o.tube
   * @param {{ position: Float32Array, index: Int32Array, bone: Int32Array, weight: Float32Array, bones: number, solid: Int32Array }} o.body
   *   her skin: four bones a point; solid: for each triangle, 1 when cloth rests on it
   * @param {Float32Array} o.rest her bones' matrices as she stands at rest
   * @param {{ triangle: Int32Array, share: Float32Array }} o.grips for each held anchor its triangle, its three shares there and its height
   * @param {Float32Array} o.clear how far each anchor hangs off her
   * @param {Int32Array} o.middles triangles of the net whose middle keeps off her too @param {number[]} o.clearMiddles how far off each hangs
   * @param {{ bone: Int32Array, weight: Float32Array }} o.lean four bones an anchor: where the garment's own weights would have it
   * @param {{ hips: number, left: number, right: number }} o.legs which of her bones those are (left and right: the thighs)
   * @param {Float32Array} o.sides how much each anchor goes with each leg, two an anchor
   */
  constructor(module, { tube, body, rest, grips, clear, middles, clearMiddles, lean, legs, sides }) {
    const m = tube.count, { links, held } = tube, count = links.a.length, n = body.position.length / 3, faces = body.index.length / 3, q = middles.length / 3;
    const S = this.solver = /** @type {any} */ (new WebAssembly.Instance(module, {}).exports);
    S.tune(MOVE.gravity, MOVE.air, MOVE.grip, MOVE.feel, MOVE.deepest, MOVE.slope);
    S.net(m, count, held, tube.triangles.length / 3, q);
    S.body(n, faces, body.bones);
    const memory = S.memory.buffer; // all of it is taken by now: these views stay good
    const f32 = (name, length) => new Float32Array(memory, S.at(ARRAYS.indexOf(name)), length), i32 = (name, length) => new Int32Array(memory, S.at(ARRAYS.indexOf(name)), length);
    this.tube = tube; this.lean = lean; this.legs = legs; this.sides = sides; this.count = m;
    /** The anchors' places, four numbers each. */ this.place = f32('place', 4 * m);
    this.speed = f32('speed', 4 * m); this.want = f32('want', 4 * m); this.stray = f32('stray', m); this.bone = f32('bone', 16 * body.bones);

    const room = (a) => Math.max(MOVE.room, Math.min(MOVE.folds, tube.folds[a])), off = (d, more) => Math.max(MOVE.thin, Math.min(MOVE.thin + more, d - 0.001));
    const free = f32('free', m), thick = f32('thick', m), behind = f32('behind', m);
    for (let a = 0; a < m; a++) {
      free[a] = a < held ? 0 : 1 / Math.max(tube.mass[a], 1e-7);
      thick[a] = off(clear[a], room(a));
      behind[a] = Math.max(0, clear[a]) + MOVE.behind;
    }
    i32('from', count).set(links.a); i32('to', count).set(links.b);
    f32('rest', count).set(links.length); f32('taut', count).set(links.taut); f32('slack', count).set(links.slack);
    i32('hold', held).set(grips.triangle); f32('share', 4 * held).set(grips.share);
    i32('face', tube.triangles.length).set(tube.triangles);
    i32('middle', 3 * q).set(middles);
    f32('room', q).set(clearMiddles.map((d, p) => off(d, (room(middles[3 * p]) + room(middles[3 * p + 1]) + room(middles[3 * p + 2])) / 3)));
    i32('tri', 3 * faces).set(body.index); i32('solid', faces).set(body.solid);
    i32('skinBone', 4 * n).set(body.bone); f32('skinWeight', 4 * n).set(body.weight);
    const bind = f32('bind', 4 * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) bind[4 * i + k] = body.position[3 * i + k];

    this.turns = new Turns(tube);
    /** For each anchor a matrix from the garment's rest place to where it is now. */
    this.matrices = new Float32Array(16 * m);
    this.pose(rest);
    S.ready();
  }

  /** How high the floor is that the cloth comes to lie on. */
  floor(y) { this.solver.ground(y); }

  /** How far thigh `b` is turned from her hips, against how she stands: 0 up to the first angle of `raised`, 1 from the second on. */
  raised(now, b) {
    const h = 16 * this.legs.hips, l = 16 * b;
    let t = 0;
    for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) t += now[h + k] * now[l + k];
    const angle = (Math.acos(Math.max(-1, Math.min(1, (t - 1) / 2))) * 180) / Math.PI, [from, to] = MOVE.raised;
    const s = Math.max(0, Math.min(1, (angle - from) / (to - from)));
    return s * s * (3 - 2 * s);
  }

  /** Her skin, and the places the anchors must stay near, for bones as they are now. */
  pose(now) {
    const { lean, sides, stray, want, count: m } = this, { at } = this.tube;
    const left = this.raised(now, this.legs.left), right = this.raised(now, this.legs.right);
    for (let a = 0; a < m; a++) {
      const k = Math.min(1, left * sides[2 * a] + right * sides[2 * a + 1]), most = this.tube.stray[a];
      stray[a] = most + (Math.min(most, MOVE.close) - most) * k;
    }
    this.bone.set(now.length > this.bone.length ? now.subarray(0, this.bone.length) : now);
    this.solver.skin();
    for (let a = 0; a < m; a++) {
      const x = at[3 * a], y = at[3 * a + 1], z = at[3 * a + 2];
      let X = 0, Y = 0, Z = 0;
      for (let c = 4 * a; c < 4 * a + 4; c++) {
        const w = lean.weight[c];
        if (w === 0) continue;
        const e = 16 * lean.bone[c];
        X += w * (now[e] * x + now[e + 4] * y + now[e + 8] * z + now[e + 12]);
        Y += w * (now[e + 1] * x + now[e + 5] * y + now[e + 9] * z + now[e + 13]);
        Z += w * (now[e + 2] * x + now[e + 6] * y + now[e + 10] * z + now[e + 14]);
      }
      want[4 * a] = X; want[4 * a + 1] = Y; want[4 * a + 2] = Z;
    }
  }

  /**
   * Hangs the cloth where the garment's own weights have it and lets it settle. Nothing of what was before counts.
   * @param {Float32Array} now her bones' matrices (rest place to world), 16 numbers a bone
   */
  hang(now) {
    const S = this.solver;
    this.pose(now);
    S.advance(); S.follow(); S.advance(); // she stands still while it settles
    this.place.set(this.want);
    this.speed.fill(0);
    for (let k = 0; k < MOVE.settle; k++) { S.follow(); S.solve(MOVE.rate / 60, 1); }
    this.turns.start();
    this.turns.write(this.place, this.matrices, 30);
  }

  /** The next step, `dt` seconds after the last one. @param {Float32Array} now @param {number} dt */
  step(now, dt) {
    const S = this.solver;
    S.advance();
    this.pose(now);
    S.follow();
    S.solve(Math.max(1, Math.round(dt * MOVE.rate)), dt * 60);
    this.turns.write(this.place, this.matrices, 4);
  }

  /** The solver's zero goes `by` metres (three numbers) from where it was; the cloth and she stay where they stand. */
  rebase(by) {
    for (let a = 0; a < this.count; a++) for (let k = 0; k < 3; k++) { this.place[4 * a + k] -= by[k]; this.matrices[16 * a + 12 + k] -= by[k]; }
    for (let e = 12; e < this.bone.length; e += 16) for (let k = 0; k < 3; k++) this.bone[e + k] -= by[k];
    this.solver.skin();
  }

  /** @returns {NetState} */
  getState() { return { at: this.place.slice(), speed: this.speed.slice(), turn: this.turns.turn.slice() }; }

  /** Goes on from getState(). @param {NetState} s @param {Float32Array} now her bones' matrices as they were then */
  setState(s, now) {
    this.pose(now);
    this.place.set(s.at); this.speed.set(s.speed); this.turns.turn.set(s.turn);
    this.solver.follow();
    this.turns.write(this.place, this.matrices, 0);
  }
}

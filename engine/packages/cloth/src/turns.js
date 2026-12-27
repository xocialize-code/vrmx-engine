// How each anchor is turned: as the anchors beside it are, and the way the net faces there. The turn is the rotation in
// the sum of their products (Müller, Bender, Chentanez and Macklin, "A Robust Method to Extract the Rotational Part of
// Deformations", 2016), found from the last step's by a few rounds.

export class Turns {
  /** @param {{ count: number, at: Float32Array, triangles: Int32Array, neighbours: number[][] }} tube */
  constructor({ count, at, triangles, neighbours }) {
    this.count = count; this.at = at; this.triangles = triangles;
    /** The anchors' turns, quaternions x y z w: part of the simulated state. */
    this.turn = new Float64Array(4 * count);
    this.from = new Int32Array(count + 1);
    neighbours.forEach((l, a) => { this.from[a + 1] = this.from[a] + l.length; });
    this.near = Int32Array.from(neighbours.flat());
    this.facing0 = new Float64Array(3 * count); this.facing = new Float64Array(3 * count);
    /** How much the way the net faces counts beside the neighbours. */ this.size = new Float64Array(count);
    this.sum = new Float64Array(9);
    this.faces(at, 3, this.facing0);
    for (let a = 0; a < count; a++) {
      const n = this.from[a + 1] - this.from[a];
      let s = 0;
      for (let e = this.from[a]; e < this.from[a + 1]; e++) for (let k = 0; k < 3; k++) { const d = at[3 * this.near[e] + k] - at[3 * a + k]; s += d * d; }
      this.size[a] = (s / (n || 1)) * Math.max(1, n / 2);
    }
    this.start();
  }

  start() { for (let a = 0; a < this.count; a++) { this.turn[4 * a] = this.turn[4 * a + 1] = this.turn[4 * a + 2] = 0; this.turn[4 * a + 3] = 1; } }

  /** The way the net faces at each anchor, for places X of `wide` numbers each. */
  faces(X, wide, out) {
    const T = this.triangles;
    out.fill(0);
    for (let t = 0; t < T.length; t += 3) {
      const a = wide * T[t], b = wide * T[t + 1], c = wide * T[t + 2];
      const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2], vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (let e = 0; e < 3; e++) { const k = 3 * T[t + e]; out[k] += nx; out[k + 1] += ny; out[k + 2] += nz; }
    }
    for (let k = 0; k < out.length; k += 3) {
      const l = Math.hypot(out[k], out[k + 1], out[k + 2]) || 1;
      out[k] /= l; out[k + 1] /= l; out[k + 2] /= l;
    }
  }

  /**
   * @param {Float32Array} X the anchors now, four numbers each
   * @param {Float32Array} out a matrix each: from the garment's rest place to where it is now
   * @param {number} rounds how many rounds at most (0: the turns as they are)
   */
  write(X, out, rounds) {
    const { at, turn: Q, from, near, facing0, facing, size, sum: S } = this;
    this.faces(X, 4, facing);
    for (let a = 0; a < this.count; a++) {
      S.fill(0);
      for (let e = from[a]; e <= from[a + 1]; e++) {
        const last = e === from[a + 1], b = last ? 0 : near[e], k = last ? size[a] : 1;
        const cx = last ? facing[3 * a] : X[4 * b] - X[4 * a], cy = last ? facing[3 * a + 1] : X[4 * b + 1] - X[4 * a + 1], cz = last ? facing[3 * a + 2] : X[4 * b + 2] - X[4 * a + 2];
        const rx = k * (last ? facing0[3 * a] : at[3 * b] - at[3 * a]), ry = k * (last ? facing0[3 * a + 1] : at[3 * b + 1] - at[3 * a + 1]), rz = k * (last ? facing0[3 * a + 2] : at[3 * b + 2] - at[3 * a + 2]);
        S[0] += cx * rx; S[1] += cx * ry; S[2] += cx * rz;
        S[3] += cy * rx; S[4] += cy * ry; S[5] += cy * rz;
        S[6] += cz * rx; S[7] += cz * ry; S[8] += cz * rz;
      }
      let x = Q[4 * a], y = Q[4 * a + 1], z = Q[4 * a + 2], w = Q[4 * a + 3];
      let r0, r1, r2, r3, r4, r5, r6, r7, r8;
      for (let n = 0; ; n++) {
        r0 = 1 - 2 * (y * y + z * z); r1 = 2 * (x * y - w * z); r2 = 2 * (x * z + w * y);
        r3 = 2 * (x * y + w * z); r4 = 1 - 2 * (x * x + z * z); r5 = 2 * (y * z - w * x);
        r6 = 2 * (x * z - w * y); r7 = 2 * (y * z + w * x); r8 = 1 - 2 * (x * x + y * y);
        if (n === rounds) break;
        const d = 1 / (Math.abs(r0 * S[0] + r3 * S[3] + r6 * S[6] + r1 * S[1] + r4 * S[4] + r7 * S[7] + r2 * S[2] + r5 * S[5] + r8 * S[8]) + 1e-12);
        const ox = d * (r3 * S[6] - r6 * S[3] + r4 * S[7] - r7 * S[4] + r5 * S[8] - r8 * S[5]);
        const oy = d * (r6 * S[0] - r0 * S[6] + r7 * S[1] - r1 * S[7] + r8 * S[2] - r2 * S[8]);
        const oz = d * (r0 * S[3] - r3 * S[0] + r1 * S[4] - r4 * S[1] + r2 * S[5] - r5 * S[2]);
        const angle = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (angle < 1e-7) break;
        const s = Math.sin(angle / 2) / angle, qx = ox * s, qy = oy * s, qz = oz * s, qw = Math.cos(angle / 2);
        const X1 = qw * x + qx * w + qy * z - qz * y, Y1 = qw * y - qx * z + qy * w + qz * x, Z1 = qw * z + qx * y - qy * x + qz * w, W1 = qw * w - qx * x - qy * y - qz * z;
        const l = 1 / Math.sqrt(X1 * X1 + Y1 * Y1 + Z1 * Z1 + W1 * W1);
        x = X1 * l; y = Y1 * l; z = Z1 * l; w = W1 * l;
      }
      Q[4 * a] = x; Q[4 * a + 1] = y; Q[4 * a + 2] = z; Q[4 * a + 3] = w;
      const i = 16 * a, px = at[3 * a], py = at[3 * a + 1], pz = at[3 * a + 2];
      out[i] = r0; out[i + 1] = r3; out[i + 2] = r6; out[i + 3] = 0;
      out[i + 4] = r1; out[i + 5] = r4; out[i + 6] = r7; out[i + 7] = 0;
      out[i + 8] = r2; out[i + 9] = r5; out[i + 10] = r8; out[i + 11] = 0;
      out[i + 12] = X[4 * a] - (r0 * px + r1 * py + r2 * pz);
      out[i + 13] = X[4 * a + 1] - (r3 * px + r4 * py + r5 * pz);
      out[i + 14] = X[4 * a + 2] - (r6 * px + r7 * py + r8 * pz);
      out[i + 15] = 1;
    }
  }
}

const A = new Float64Array(4), B = new Float64Array(4);
/** The turn in a matrix that only turns and moves, as a quaternion. */
function turnOf(M, i, q) {
  const a = M[i], b = M[i + 5], c = M[i + 10], t = a + b + c;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); q[0] = (M[i + 6] - M[i + 9]) * s; q[1] = (M[i + 8] - M[i + 2]) * s; q[2] = (M[i + 1] - M[i + 4]) * s; q[3] = 0.25 / s; }
  else if (a > b && a > c) { const s = 2 * Math.sqrt(1 + a - b - c); q[0] = 0.25 * s; q[1] = (M[i + 4] + M[i + 1]) / s; q[2] = (M[i + 8] + M[i + 2]) / s; q[3] = (M[i + 6] - M[i + 9]) / s; }
  else if (b > c) { const s = 2 * Math.sqrt(1 + b - a - c); q[0] = (M[i + 4] + M[i + 1]) / s; q[1] = 0.25 * s; q[2] = (M[i + 9] + M[i + 6]) / s; q[3] = (M[i + 8] - M[i + 2]) / s; }
  else { const s = 2 * Math.sqrt(1 + c - a - b); q[0] = (M[i + 8] + M[i + 2]) / s; q[1] = (M[i + 9] + M[i + 6]) / s; q[2] = 0.25 * s; q[3] = (M[i + 1] - M[i + 4]) / s; }
}

/**
 * The anchors' matrices between two steps, for a picture: each turned part of the way, and the cloth at it that far
 * along its own way. (A matrix's last column is where it takes the world's origin: blending that would cut corners.)
 * @param {Float32Array} before @param {Float32Array} after @param {Float32Array} at the anchors at rest
 * @param {number} t 0 to 1 @param {Float32Array} out
 */
export function between(before, after, at, t, out) {
  for (let i = 0, k = 0; i < after.length; i += 16, k += 3) {
    turnOf(before, i, A); turnOf(after, i, B);
    const near = A[0] * B[0] + A[1] * B[1] + A[2] * B[2] + A[3] * B[3] < 0 ? -t : t; // the short way round
    let x = A[0] * (1 - t) + B[0] * near, y = A[1] * (1 - t) + B[1] * near, z = A[2] * (1 - t) + B[2] * near, w = A[3] * (1 - t) + B[3] * near;
    const l = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
    x *= l; y *= l; z *= l; w *= l;
    out[i] = 1 - 2 * (y * y + z * z); out[i + 1] = 2 * (x * y + w * z); out[i + 2] = 2 * (x * z - w * y);
    out[i + 4] = 2 * (x * y - w * z); out[i + 5] = 1 - 2 * (x * x + z * z); out[i + 6] = 2 * (y * z + w * x);
    out[i + 8] = 2 * (x * z + w * y); out[i + 9] = 2 * (y * z - w * x); out[i + 10] = 1 - 2 * (x * x + y * y);
    out[i + 3] = out[i + 7] = out[i + 11] = 0; out[i + 15] = 1;
    const X = at[k], Y = at[k + 1], Z = at[k + 2];
    for (let c = 0; c < 3; c++) {
      const from = before[i + c] * X + before[i + 4 + c] * Y + before[i + 8 + c] * Z + before[i + 12 + c];
      const to = after[i + c] * X + after[i + 4 + c] * Y + after[i + 8 + c] * Z + after[i + 12 + c];
      out[i + 12 + c] = from + (to - from) * t - (out[i + c] * X + out[i + 4 + c] * Y + out[i + 8 + c] * Z);
    }
  }
}

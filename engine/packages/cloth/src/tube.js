// What is worked out once for a garment: a tube of anchors round everything that hangs from her hips, the links between
// them, and which four anchors each point of the garment follows. Arrays in, arrays out; it needs only the finished
// mesh. All layers and folds follow the one tube, so they can't pass through each other.

/** Metres and seconds. Found on skirts and dresses on three figures (Spec, Spec-F, Spec-M) in five motions. */
export const TUBE = Object.freeze({
  /** Anchors round her, and rows from her hips to the hem. */
  round: 24, down: 9,
  /** The cloth is free from so much above her hip joints on; it goes over from her weights to the anchors within twice `band`. */
  above: 0.1, band: 0.03,
  /** A thread that is pulled holds; one that is pushed gives way, `give` times as easily as the fabric bends. Across a square it holds `shear` times as easily as it bends. */
  stretch: 2.5e-7, give: 10, shear: 0.2,
  /** How far an anchor may stray from where the garment's own weights would have it: at the hips, and so much more for each metre further down. */
  strayAtHips: 0.04, stray: 0.4,
  /** Cloth that lies closer to her than this below the hips goes round one leg (trousers, stockings) and stays on her weights. */
  close: 0.02,
  /** With less cloth than this below the hip joints nothing is moved. */
  least: 0.18,
});

/** The stiffness of a fabric that says nothing: a middling cotton (VRMX-W §5). */
const COTTON = 0.47;
/**
 * How much a garment's own stiffness counts. This net is coarser than the cloth it stands for, so with all of it (1) a
 * leather skirt hardly swings and silk swings too far. Tried on eight fabrics beside cloth of every point.
 */
const COUNTS = 0.3;

/** What a fabric does, from its stiffness (0 to 1) and its weight (g/m²). Without them: cotton. */
export function fabricOf({ stiffness = COTTON, weight = 200 } = {}) {
  return { bend: Math.pow(10, 1 - 3.6 * stiffness), weight: weight / 1000 };
}

/**
 * What one net does for garments that may say how stiff they are: the mean of it, each point by the cloth round it that
 * hangs. Without a word from any of them it is fabricOf(), to the last bit.
 * @param {{ position: Float32Array, index: ArrayLike<number>, points: number[], stiffness: (point: number) => number | null }[]} garments
 *   points: those that hang
 */
export function fabricOfAll(garments) {
  let more = 0, whole = 0;
  for (const g of garments) {
    const area = areas(g.position, g.index);
    for (const i of g.points) { more += area[i] * ((g.stiffness(i) ?? COTTON) - COTTON); whole += area[i]; }
  }
  return fabricOf({ stiffness: COTTON + (whole > 0 ? (COUNTS * more) / whole : 0) });
}

/** The height from which on down the cloth may be free. */
export const topOf = (hipY) => hipY + TUBE.above + TUBE.band;

const unit = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const soft = (x) => { const t = unit(x); return t * t * (3 - 2 * t); };

/**
 * @typedef {{ count: number, round: number, down: number, at: Float32Array, triangles: Int32Array,
 *   links: { a: number[], b: number[], length: number[], taut: number[], slack: number[] }, neighbours: number[][],
 *   held: number, mass: Float64Array, stray: Float32Array, folds: Float32Array,
 *   follow: { anchor: Int32Array, share: Float32Array }, loose: Float32Array }} Tube
 *   at: the anchors at rest; held: how many of them, the first ones, ride on her; folds: how far the cloth's folds reach
 *   in from the tube at each; follow: four anchors a point and their shares; loose: 0 where a point stays on her
 *   weights, 1 where it follows the anchors
 */

/**
 * @param {{ position: Float32Array, index: ArrayLike<number>, onArm: Uint8Array, off: Float32Array }} cloth the garments
 *   as one mesh; onArm: 1 for a point that belongs to an arm; off: how far each point hangs from her
 * @param {number} hipY the height of her hip joints
 * @param {{ bend: number, weight: number }} [fabric] fabricOf()
 * @returns {Tube | null} null when nothing hangs
 */
export function planTube({ position: P, index: T, onArm, off }, hipY, fabric = fabricOf()) {
  const { round, down } = TUBE, N = P.length / 3, top = topOf(hipY), onLeg = closeToOneLeg(P, T, off, hipY);
  const points = [];
  let cx = 0, cz = 0, lowest = Infinity;
  for (let i = 0; i < N; i++) {
    if (onArm[i] || onLeg[i] || !(P[3 * i + 1] < top + 0.04)) continue;
    points.push(i);
    cx += P[3 * i]; cz += P[3 * i + 2];
    lowest = Math.min(lowest, P[3 * i + 1]);
  }
  if (points.length < 30 || lowest > hipY - TUBE.least) return null;
  cx /= points.length; cz /= points.length;

  // where a point is on the tube: how far round (0 to `round`), and how far down (0 to `down`) to the hem below it
  const id = (row, c) => row * round + ((c + round) % round);
  const turn = (i) => { const a = Math.atan2(P[3 * i + 2] - cz, P[3 * i] - cx) / (2 * Math.PI); return (a - Math.floor(a)) * round; };
  const lows = new Float64Array(round).fill(Infinity);
  for (const i of points) { const c = Math.floor(turn(i)); for (const k of [c % round, (c + 1) % round]) lows[k] = Math.min(lows[k], P[3 * i + 1]); }
  for (let c = 0; c < round; c++) if (!(lows[c] < top - 0.1)) lows[c] = lowest;
  const hem = Array.from(lows, (h, c) => (lows[(c + round - 1) % round] + 2 * h + lows[(c + 1) % round]) / 4);
  const place = (i) => {
    const u = turn(i), c = Math.floor(u) % round, a = u - Math.floor(u);
    const h = hem[c] * (1 - a) + hem[(c + 1) % round] * a, v = unit((top - P[3 * i + 1]) / (top - h)) * down;
    const row = Math.min(down - 1, Math.floor(v)), b = v - row;
    return [[id(row, c), (1 - a) * (1 - b)], [id(row, c + 1), a * (1 - b)], [id(row + 1, c), (1 - a) * b], [id(row + 1, c + 1), a * b]];
  };

  // how far out the cloth hangs at each place of the tube; places without cloth are filled from beside them
  const count = round * (down + 1), out = new Float64Array(count), had = new Float64Array(count), places = points.map(place);
  points.forEach((i, n) => {
    const r = Math.hypot(P[3 * i] - cx, P[3 * i + 2] - cz);
    for (const [k, w] of places[n]) { out[k] += w * r; had[k] += w; }
  });
  for (let k = 0; k < count; k++) out[k] = had[k] > 1e-3 ? out[k] / had[k] : NaN;
  for (let pass = 0; pass < 40 && out.some(Number.isNaN); pass++) {
    const was = out.slice();
    for (let k = 0; k < count; k++) {
      if (!Number.isNaN(was[k])) continue;
      const row = Math.floor(k / round), c = k % round;
      const near = [id(row, c + 1), id(row, c - 1), k - round, k + round].filter((x) => x >= 0 && x < count && !Number.isNaN(was[x]));
      if (near.length) out[k] = near.reduce((s, x) => s + was[x], 0) / near.length;
    }
  }
  const at = new Float32Array(3 * count);
  for (let k = 0; k < count; k++) {
    const row = Math.floor(k / round), c = k % round, a = (2 * Math.PI * c) / round;
    at[3 * k] = cx + out[k] * Math.cos(a);
    at[3 * k + 1] = top - ((top - hem[c]) * row) / down;
    at[3 * k + 2] = cz + out[k] * Math.sin(a);
  }

  // links along, across, over the diagonals, and over two for the bend
  const links = { a: [], b: [], length: [], taut: [], slack: [] };
  const link = (a, b, taut, slack) => {
    links.a.push(a); links.b.push(b); links.taut.push(taut); links.slack.push(slack);
    links.length.push(Math.hypot(at[3 * a] - at[3 * b], at[3 * a + 1] - at[3 * b + 1], at[3 * a + 2] - at[3 * b + 2]));
  };
  const { bend } = fabric, triangles = [];
  for (let row = 0; row <= down; row++) for (let c = 0; c < round; c++) {
    const k = id(row, c);
    link(k, id(row, c + 1), TUBE.stretch, bend * TUBE.give);
    link(k, id(row, c + 2), bend, bend);
    if (row < down) {
      const right = id(row, c + 1), below = id(row + 1, c), across = id(row + 1, c + 1);
      link(k, below, TUBE.stretch, bend * TUBE.give);
      link(k, across, bend * TUBE.shear, bend * TUBE.give);
      link(right, below, bend * TUBE.shear, bend * TUBE.give);
      if ((row + c) % 2) triangles.push(k, across, below, k, right, across); else triangles.push(k, right, below, right, across, below);
    }
    if (row + 2 <= down) link(k, id(row + 2, c), bend, bend);
  }
  faceOut(triangles, at, cx, cz);

  // each anchor weighs as much as the cloth that follows it
  const follow = { anchor: new Int32Array(4 * N), share: new Float32Array(4 * N) }, loose = new Float32Array(N);
  const area = areas(P, T), mass = new Float64Array(count);
  let whole = 0;
  points.forEach((i, n) => {
    loose[i] = soft((hipY + TUBE.above + TUBE.band - P[3 * i + 1]) / (2 * TUBE.band));
    const kg = area[i] * fabric.weight;
    whole += kg;
    places[n].forEach(([k, w], e) => { follow.anchor[4 * i + e] = k; follow.share[4 * i + e] = w; mass[k] += w * kg; });
  });
  for (let k = 0; k < count; k++) mass[k] = Math.max(mass[k], (0.2 * whole) / count);
  const neighbours = Array.from({ length: count }, (_, k) => {
    const row = Math.floor(k / round), c = k % round;
    return [id(row, c + 1), id(row, c - 1), ...(row ? [id(row - 1, c)] : []), ...(row < down ? [id(row + 1, c)] : [])];
  });

  // how far the folds reach in from the tube round each anchor
  const folds = new Float32Array(count);
  points.forEach((i, n) => {
    if (!(loose[i] > 0.5)) return;
    let r = 0;
    for (const [k, w] of places[n]) r += w * out[k];
    const deep = r - Math.hypot(P[3 * i] - cx, P[3 * i + 2] - cz);
    for (const [k, w] of places[n]) if (w > 0.2) folds[k] = Math.max(folds[k], deep);
  });
  const stray = Float32Array.from({ length: count }, (_, k) => TUBE.strayAtHips + TUBE.stray * Math.max(0, hipY + TUBE.above - TUBE.band - at[3 * k + 1]));
  return { count, round, down, at, triangles: Int32Array.from(triangles), links, neighbours, held: 2 * round, mass, stray, folds, follow, loose };
}

/** Turns all triangles round if the first one faces her. */
function faceOut(triangles, at, cx, cz) {
  const [i, j, k] = triangles.slice(0, 3).map((a) => 3 * a);
  const nx = (at[j + 1] - at[i + 1]) * (at[k + 2] - at[i + 2]) - (at[j + 2] - at[i + 2]) * (at[k + 1] - at[i + 1]);
  const nz = (at[j] - at[i]) * (at[k + 1] - at[i + 1]) - (at[j + 1] - at[i + 1]) * (at[k] - at[i]);
  if (nx * (at[i] - cx) + nz * (at[i + 2] - cz) >= 0) return;
  for (let t = 0; t < triangles.length; t += 3) [triangles[t + 1], triangles[t + 2]] = [triangles[t + 2], triangles[t + 1]];
}

/** How much cloth each point stands for, m². */
function areas(P, T) {
  const a = new Float64Array(P.length / 3);
  for (let t = 0; t < T.length; t += 3) {
    const i = 3 * T[t], j = 3 * T[t + 1], k = 3 * T[t + 2];
    const ux = P[j] - P[i], uy = P[j + 1] - P[i + 1], uz = P[j + 2] - P[i + 2], vx = P[k] - P[i], vy = P[k + 1] - P[i + 1], vz = P[k + 2] - P[i + 2];
    const s = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 6;
    a[i / 3] += s; a[j / 3] += s; a[k / 3] += s;
  }
  return a;
}

/**
 * Which points belong to cloth that goes round one leg: a part that holds together and lies close to her below the hips.
 * @param {Float32Array} P @param {ArrayLike<number>} T @param {Float32Array} off how far each point hangs from her
 * @param {number} hipY
 */
export function closeToOneLeg(P, T, off, hipY) {
  const N = P.length / 3, up = Int32Array.from({ length: N }, (_, i) => i), first = new Map();
  const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const join = (i, j) => { up[root(i)] = root(j); };
  for (let i = 0; i < N; i++) {
    const k = `${Math.round(P[3 * i] * 1e4)},${Math.round(P[3 * i + 1] * 1e4)},${Math.round(P[3 * i + 2] * 1e4)}`;
    if (first.has(k)) join(i, first.get(k)); else first.set(k, i);
  }
  for (let t = 0; t < T.length; t += 3) { join(T[t], T[t + 1]); join(T[t + 1], T[t + 2]); }
  const parts = new Map();
  for (let i = 0; i < N; i++) { const k = root(i); if (!parts.has(k)) parts.set(k, []); parts.get(k).push(i); }
  const on = new Uint8Array(N);
  for (const part of parts.values()) {
    const low = part.filter((i) => P[3 * i + 1] < hipY - 0.05);
    if (low.length < 20) continue;
    const far = low.map((i) => off[i]).sort((x, y) => x - y);
    if (far[far.length >> 1] < TUBE.close) for (const i of part) on[i] = 1;
  }
  return on;
}

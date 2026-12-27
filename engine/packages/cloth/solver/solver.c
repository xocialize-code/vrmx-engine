// Live cloth's solver: a net of a few hundred anchors moved on her moving skin, in C for WebAssembly.
//
//   sh: node engine/packages/cloth/solver/build.mjs     compiles this into src/solver.js
//
// Position based dynamics with small steps. One step: the held anchors follow her skin, the others fall, links hold them
// together, nothing strays far from where the garment's own weights would have it, nothing ends up behind her, the skin
// and the floor push out what is in them (with friction), and what is left of the way moved is the new speed.
//
// Only + - * / and square roots, no fused multiply-add, one thread: the same bits in every engine (AB-L-0346).
// No library: memory is taken once, when a net and a body are set up, and never given back; an instance holds one net.
//
// Modelled on the solver of FashionCraft, which is under the MIT licence (../LICENCE-FASHIONCRAFT.txt):
//   Copyright (c) 2026 erythrofr and ClothCraft contributors
//   Copyright (c) 2026 Ricardo Rivadeneira and FashionCraft contributors

typedef unsigned char u8;
typedef int i32;
typedef float f32;
typedef unsigned long usize;
typedef f32 V __attribute__((vector_size(16))); // x, y, z and a spare
#define EXPORT(name) __attribute__((export_name(#name)))

static inline f32 root(f32 x) { return __builtin_sqrtf(x); }
static inline f32 dot(V a, V b) { V m = a * b; return m[0] + m[1] + m[2]; }
static inline V cross(V a, V b) {
  V a1 = __builtin_shufflevector(a, a, 1, 2, 0, 3), b1 = __builtin_shufflevector(b, b, 1, 2, 0, 3);
  V c = a * b1 - a1 * b;
  return __builtin_shufflevector(c, c, 1, 2, 0, 3);
}
static inline V all(f32 x) { return (V){x, x, x, x}; }
static inline V vmin(V a, V b) { return (V)__builtin_wasm_min_f32x4(a, b); }
static inline V vmax(V a, V b) { return (V)__builtin_wasm_max_f32x4(a, b); }

// ---------------------------------------------------------------- memory

extern u8 __heap_base;
static usize top = 0;
static void *alloc(i32 bytes) {
  if (!top) top = ((usize)&__heap_base + 15) & ~15ul;
  usize p = top;
  top = (top + (usize)bytes + 15) & ~15ul;
  usize have = (usize)__builtin_wasm_memory_size(0) << 16;
  if (top > have) __builtin_wasm_memory_grow(0, (top - have + 65535) >> 16);
  return (void *)p;
}
#define NEW(T, count) ((T *)alloc((i32)sizeof(T) * (count)))

// ---------------------------------------------------------------- the net

// how the cloth moves: tune()
static f32 gravity, air, grip;
static f32 feel;    // how far off an anchor still finds her skin
static f32 deepest; // of a push out of her, or back over her, only so much gives speed: the rest just moves the anchor
static f32 slope;   // how much farther behind its place an anchor may be for each metre it went sideways
#define SINK 0.1f   // the floor gives way to her by no more than this, metres
static f32 level;   // the height of the floor

static i32 anchors, links, held, faces, middles;
static V *x, *v, *p;       // places, speeds, and the places a step tries
static f32 *w, *thick;     // one over an anchor's mass (0: held); how far it keeps off her
static i32 *from, *to;     // a link's two anchors
static f32 *rest, *taut, *slack; // its length; how it gives when pulled longer, and when pushed shorter
static i32 *hold; static f32 *share; // a held anchor's triangle of her skin; its three shares there and its height over it
static i32 *face;          // the net's triangles
static i32 *middle; static f32 *room; // triangles whose middle keeps off her too, and how far
static V *want; static f32 *stray;    // where the garment's own weights would have an anchor, and how far from there it may be
static V *way; static f32 *behind;    // the way the net faces there, and how far behind that place an anchor may be

// ---------------------------------------------------------------- her body

static i32 points, triangles, nodes;
static V *a, *b, *na, *nb;  // her skin before and after the step, and the way it faces
static i32 *tri; static i32 *solid; // her triangles; 0: one the cloth passes through (arms and hands)
static V *bind, *bone; static i32 *skinBone; static f32 *skinWeight;
// a tree of boxes over her triangles; a node's first child follows it, `second` is the other (or a leaf's first triangle)
static V *lo, *up; static i32 *order, *second, *leaf; static f32 *key; static V *centre;
// what each anchor, then each middle, touches: a triangle (or -1) and the place on it
static i32 *near; static f32 *nearU, *nearV;

EXPORT(tune) void tune(f32 g, f32 drag, f32 friction, f32 feels, f32 calm, f32 slopes) {
  gravity = g; air = drag; grip = friction; feel = feels; deepest = calm; slope = slopes; level = 0;
}
EXPORT(ground) void ground(f32 y) { level = y; }

EXPORT(net) void net(i32 anchorCount, i32 linkCount, i32 heldCount, i32 faceCount, i32 middleCount) {
  anchors = anchorCount; links = linkCount; held = heldCount; faces = faceCount; middles = middleCount;
  x = NEW(V, anchors); v = NEW(V, anchors); p = NEW(V, anchors); w = NEW(f32, anchors); thick = NEW(f32, anchors);
  from = NEW(i32, links); to = NEW(i32, links); rest = NEW(f32, links); taut = NEW(f32, links); slack = NEW(f32, links);
  hold = NEW(i32, held); share = NEW(f32, 4 * held);
  face = NEW(i32, 3 * faces); middle = NEW(i32, 3 * middles); room = NEW(f32, middles);
  want = NEW(V, anchors); stray = NEW(f32, anchors); way = NEW(V, anchors); behind = NEW(f32, anchors);
  near = NEW(i32, anchors + middles); nearU = NEW(f32, anchors + middles); nearV = NEW(f32, anchors + middles);
}

EXPORT(body) void body(i32 pointCount, i32 triangleCount, i32 boneCount) {
  points = pointCount; triangles = triangleCount;
  a = NEW(V, points); b = NEW(V, points); na = NEW(V, points); nb = NEW(V, points);
  tri = NEW(i32, 3 * triangles); solid = NEW(i32, triangles);
  bind = NEW(V, points); bone = NEW(V, 4 * boneCount); skinBone = NEW(i32, 4 * points); skinWeight = NEW(f32, 4 * points);
  lo = NEW(V, 2 * triangles); up = NEW(V, 2 * triangles); order = NEW(i32, triangles);
  second = NEW(i32, 2 * triangles); leaf = NEW(i32, 2 * triangles); key = NEW(f32, triangles); centre = NEW(V, triangles);
}

// Where each array is. motion.js names them in this order.
EXPORT(at) void *at(i32 k) {
  void *arrays[] = {x, v, w, thick, from, to, rest, taut, slack, hold, share, face, middle, room, want, stray, behind, tri, solid, bind, bone, skinBone, skinWeight};
  return arrays[k];
}

// ---------------------------------------------------------------- her skin

/** Her skin's points from her bones as they are now. */
EXPORT(skin) void skin(void) {
  for (i32 i = 0; i < points; i++) {
    V q = bind[i], o = all(0);
    for (i32 c = 0; c < 4; c++) {
      f32 k = skinWeight[4 * i + c];
      if (k == 0) continue;
      const V *m = bone + 4 * skinBone[4 * i + c];
      o += (m[0] * all(q[0]) + m[1] * all(q[1]) + m[2] * all(q[2]) + m[3]) * all(k);
    }
    o[3] = 0;
    b[i] = o;
  }
}

static void normals(const V *q, V *out) {
  for (i32 i = 0; i < points; i++) out[i] = all(0);
  for (i32 t = 0; t < triangles; t++) {
    i32 i = tri[3 * t], j = tri[3 * t + 1], k = tri[3 * t + 2];
    V m = cross(q[j] - q[i], q[k] - q[i]);
    out[i] += m; out[j] += m; out[k] += m;
  }
  for (i32 i = 0; i < points; i++) { f32 l = root(dot(out[i], out[i])); out[i] = l > 0 ? out[i] / all(l) : (V){0, 1, 0, 0}; }
}

/** The boxes round her triangles as they are at the start of the step. */
static void refit(void) {
  for (i32 m = nodes - 1; m >= 0; m--) {
    if (leaf[m] > 0) {
      V l = all(1e9f), h = all(-1e9f);
      for (i32 k = second[m]; k < second[m] + leaf[m]; k++) {
        i32 t = order[k];
        for (i32 c = 0; c < 3; c++) { V q = a[tri[3 * t + c]]; l = vmin(l, q); h = vmax(h, q); }
      }
      lo[m] = l; up[m] = h;
    } else {
      i32 r = second[m];
      lo[m] = vmin(lo[m + 1], lo[r]); up[m] = vmax(up[m + 1], up[r]);
    }
  }
}

// heapsort by key, equal keys by number: one order, whatever they came in
static i32 after(i32 s, i32 t) { return key[s] > key[t] || (key[s] == key[t] && s > t); }
static void sift(i32 *o, i32 i, i32 count) {
  for (;;) {
    i32 c = 2 * i + 1;
    if (c >= count) return;
    if (c + 1 < count && after(o[c + 1], o[c])) c++;
    if (after(o[i], o[c])) return;
    i32 t = o[i]; o[i] = o[c]; o[c] = t;
    i = c;
  }
}
static void sort(i32 *o, i32 count) {
  for (i32 i = count / 2 - 1; i >= 0; i--) sift(o, i, count);
  for (i32 e = count - 1; e > 0; e--) { i32 t = o[0]; o[0] = o[e]; o[e] = t; sift(o, 0, e); }
}
static i32 grow(i32 first, i32 last) {
  i32 me = nodes++;
  leaf[me] = 0;
  if (last - first <= 6) { second[me] = first; leaf[me] = last - first; return me; }
  V l = all(1e9f), h = all(-1e9f);
  for (i32 k = first; k < last; k++) { l = vmin(l, centre[order[k]]); h = vmax(h, centre[order[k]]); }
  V e = h - l;
  i32 axis = e[0] > e[1] ? (e[0] > e[2] ? 0 : 2) : (e[1] > e[2] ? 1 : 2);
  for (i32 k = first; k < last; k++) key[order[k]] = centre[order[k]][axis];
  sort(order + first, last - first);
  i32 half = (first + last) / 2;
  grow(first, half);
  second[me] = grow(half, last);
  return me;
}

/** Once, when the arrays are filled and skin() has run for her rest pose. */
EXPORT(ready) void ready(void) {
  for (i32 t = 0; t < triangles; t++) { order[t] = t; centre[t] = (b[tri[3 * t]] + b[tri[3 * t + 1]] + b[tri[3 * t + 2]]) / all(3); }
  nodes = 0;
  grow(0, triangles);
  for (i32 i = 0; i < points; i++) a[i] = b[i];
  normals(b, nb);
  refit();
}

/** Where she was is where she is now. Then skin() moves her on, and follow() finds what touches her. */
EXPORT(advance) void advance(void) {
  V *t = na; na = nb; nb = t;
  for (i32 i = 0; i < points; i++) a[i] = b[i];
}

// ---------------------------------------------------------------- touching her

/** The place on a triangle nearest to q (Ericson, Real-Time Collision Detection, 5.1.5). */
static V closest(V q, V A, V B, V C) {
  V ab = B - A, ac = C - A, ap = q - A;
  f32 d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return A;
  V bp = q - B;
  f32 d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return B;
  f32 vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return A + ab * all(d1 / (d1 - d3));
  V cp = q - C;
  f32 d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return C;
  f32 vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return A + ac * all(d2 / (d2 - d6));
  f32 va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return B + (C - B) * all((d4 - d3) / ((d4 - d3) + (d5 - d6)));
  f32 k = 1 / (va + vb + vc);
  return A + ab * all(vb * k) + ac * all(vc * k);
}

/** How far q is from a node's box, squared. */
static inline f32 away(i32 m, V q) { V d = vmax(vmax(lo[m] - q, q - up[m]), all(0)); return dot(d, d); }

/** The middle of three anchors. */
static inline V middleOf(const V *s, const i32 *c) { return (s[c[0]] + s[c[1]] + s[c[2]]) / all(3); }

/** Her skin's directions and boxes, then the triangle of hers that each anchor and each middle is nearest to. */
EXPORT(follow) void follow(void) {
  normals(b, nb);
  refit();
  i32 stack[128];
  for (i32 i = 0; i < anchors + middles; i++) {
    V q = i < anchors ? x[i] : middleOf(x, middle + 3 * (i - anchors));
    f32 best = feel * feel;
    i32 hit = -1, open = 1;
    stack[0] = 0;
    while (open > 0) {
      i32 m = stack[--open];
      if (away(m, q) >= best) continue;
      if (leaf[m] > 0) {
        for (i32 k = second[m]; k < second[m] + leaf[m]; k++) {
          i32 t = order[k];
          if (!solid[t]) continue;
          V c = closest(q, a[tri[3 * t]], a[tri[3 * t + 1]], a[tri[3 * t + 2]]) - q;
          f32 d = dot(c, c);
          if (d < best) { best = d; hit = t; }
        }
      } else {
        i32 l = m + 1, r = second[m];
        if (away(l, q) < away(r, q)) { stack[open] = r; stack[open + 1] = l; } else { stack[open] = l; stack[open + 1] = r; }
        open += 2;
      }
    }
    near[i] = hit;
    if (hit < 0) continue;
    V A = a[tri[3 * hit]], B = a[tri[3 * hit + 1]], C = a[tri[3 * hit + 2]], c = closest(q, A, B, C), m = cross(B - A, C - A);
    f32 k = dot(m, m);
    if (k > 0) { nearU[i] = dot(cross(C - B, c - B), m) / k; nearV[i] = dot(cross(A - C, c - C), m) / k; } else { nearU[i] = 1; nearV[i] = 0; }
  }
}

/** The place (or direction) at shares s, t of a triangle of hers. */
static inline V on(const V *of, i32 triangle, f32 s, f32 t) {
  return of[tri[3 * triangle]] * all(s) + of[tri[3 * triangle + 1]] * all(t) + of[tri[3 * triangle + 2]] * all(1 - s - t);
}
/** Where held anchor k is, over her skin. */
static V heldAt(const V *of, i32 k) {
  i32 t = hold[k];
  V A = of[tri[3 * t]], B = of[tri[3 * t + 1]], C = of[tri[3 * t + 2]], m = cross(B - A, C - A);
  return A * all(share[4 * k]) + B * all(share[4 * k + 1]) + C * all(share[4 * k + 2]) + m / all(root(dot(m, m))) * all(share[4 * k + 3]);
}

// ---------------------------------------------------------------- the step

/** The way the net faces at each anchor where the garment's own weights have it. */
static void faceWays(void) {
  for (i32 i = 0; i < anchors; i++) way[i] = all(0);
  for (i32 t = 0; t < faces; t++) {
    i32 i = face[3 * t], j = face[3 * t + 1], k = face[3 * t + 2];
    V m = cross(want[j] - want[i], want[k] - want[i]);
    way[i] += m; way[j] += m; way[k] += m;
  }
  for (i32 i = 0; i < anchors; i++) { f32 l = root(dot(way[i], way[i])); if (l > 0) way[i] = way[i] / all(l); way[i][3] = 0; }
}

/** `portion` of a sixtieth of a second, in so many smaller steps. */
EXPORT(solve) void solve(i32 substeps, f32 portion) {
  faceWays();
  const f32 h = portion * (1.0f / 60.0f) / (f32)substeps, h2 = h * h, inv = 1 / h, part = 1 / (f32)substeps;
  f32 damp = 1 - air * h;
  if (damp < 0) damp = 0;
  const V fall = {0, -gravity * h, 0, 0};
  // Lying down she sinks into the floor a little, and so may the cloth beside her: the floor is as low as her lowest point.
  const f32 sunk = level - lo[0][1], bottom = level - (sunk > SINK ? SINK : sunk > 0 ? sunk : 0);
  for (i32 s = 0; s < substeps; s++) {
    const f32 along = (f32)(s + 1) / (f32)substeps; // how far she has got on her way through the step

    for (i32 k = 0; k < held; k++) { V A = heldAt(a, k), B = heldAt(b, k); x[k] = A + (B - A) * all(along); }
    for (i32 i = 0; i < anchors; i++) {
      if (w[i] > 0) { v[i] = (v[i] + fall) * all(damp); p[i] = x[i] + v[i] * all(h); } else p[i] = x[i];
    }

    // links: up to its length the cloth between two anchors only unfolds, which is soft; from there on it stretches
    for (i32 k = 0; k < links; k++) {
      i32 i = from[k], j = to[k];
      f32 wi = w[i], wj = w[j];
      V d = p[j] - p[i];
      f32 length = root(dot(d, d));
      if (length < 1e-9f) continue;
      f32 give = wi + wj + (length > rest[k] ? taut[k] : slack[k]) / h2;
      if (give <= 0) continue;
      V c = d * all(-(length - rest[k]) / give / length);
      p[i] -= c * all(wi); p[j] += c * all(wj);
    }

    // no farther from where its own weights have it than it may
    for (i32 i = 0; i < anchors; i++) if (stray[i] > 0 && w[i] > 0) {
      V d = p[i] - want[i];
      d[3] = 0;
      f32 l = root(dot(d, d));
      if (l > stray[i]) p[i] = want[i] + d * all(stray[i] / l);
    }
    // and on its side of her
    for (i32 i = 0; i < anchors; i++) if (w[i] > 0) {
      V d = p[i] - want[i];
      d[3] = 0;
      f32 ahead = dot(d, way[i]);
      V side = d - way[i] * all(ahead);
      f32 deep = -(behind[i] + slope * root(dot(side, side))) - ahead;
      if (deep > 0) { p[i] += way[i] * all(deep); if (deep > deepest) x[i] += way[i] * all(deep - deepest); }
    }

    // her skin, with friction; then the floor
    for (i32 i = 0; i < anchors; i++) {
      if (w[i] <= 0) continue;
      V q = p[i];
      const f32 off = thick[i];
      f32 lowest = bottom + off;
      if (near[i] >= 0) {
        i32 t = near[i];
        f32 s1 = nearU[i], s2 = nearV[i];
        V pa = on(a, t, s1, s2), pb = on(b, t, s1, s2);
        V m = on(na, t, s1, s2) * all(1 - along) + on(nb, t, s1, s2) * all(along), c = pa + (pb - pa) * all(along);
        m = m / all(root(dot(m, m)));
        f32 d = dot(q - c, m);
        if (d < off) {
          if (off - d > deepest) { V jump = m * all(off - d - deepest); x[i] += jump; q += jump; d = off - deepest; }
          V push = m * all(off - d);
          q += push;
          f32 pressed = root(dot(push, push)) + 2e-5f;
          V moved = q - x[i] - (pb - pa) * all(part), side = moved - m * all(dot(moved, m));
          f32 slide = root(dot(side, side));
          if (slide < pressed * grip * 2.5f) q -= side;
          else if (slide > 0) { f32 f = pressed * grip * 1.5f / slide; q -= side * all(f < 1 ? f : 1); }
          if (m[1] < 0 && q[1] < lowest) lowest = q[1]; // she lies on it: her skin counts, or cloth would be torn between her and the floor
        }
      }
      if (q[1] < lowest) { V o = x[i]; q = (V){o[0] + (q[0] - o[0]) * 0.4f, lowest, o[2] + (q[2] - o[2]) * 0.4f, 0}; }
      p[i] = q;
    }
    // the middle of a triangle keeps off her as well: its three anchors move together
    for (i32 k = 0; k < middles; k++) {
      i32 i = anchors + k, t = near[i];
      if (t < 0) continue;
      const i32 *c = middle + 3 * k;
      V q = middleOf(p, c);
      f32 s1 = nearU[i], s2 = nearV[i];
      V pa = on(a, t, s1, s2), pb = on(b, t, s1, s2);
      V m = on(na, t, s1, s2) * all(1 - along) + on(nb, t, s1, s2) * all(along);
      m = m / all(root(dot(m, m)));
      f32 d = dot(q - pa - (pb - pa) * all(along), m);
      if (d < room[k]) {
        f32 more = room[k] - d - deepest;
        if (more > 0) { V jump = m * all(more); for (i32 e = 0; e < 3; e++) if (w[c[e]] > 0) { x[c[e]] += jump; p[c[e]] += jump; } d += more; }
        V push = m * all(room[k] - d);
        for (i32 e = 0; e < 3; e++) if (w[c[e]] > 0) p[c[e]] += push;
      }
    }

    // the new speeds: no more than ten metres a second
    for (i32 i = 0; i < anchors; i++) {
      if (w[i] > 0) {
        V speed = (p[i] - x[i]) * all(inv);
        f32 fast = dot(speed, speed);
        if (fast > 100) speed *= all(10 / root(fast));
        v[i] = speed;
      } else v[i] = all(0);
      x[i] = p[i];
    }
  }
}

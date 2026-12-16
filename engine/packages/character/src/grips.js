// How the hand closes on what is held (VRMX-W §8.2, W50; AB-A-0415). A pinned item may carry `fingers`, in `attach` or
// in a state: VRM finger and thumb bone → unit quaternion, the bone's turn from the T-pose, as a normalized bone takes
// it. A pose pass after the mixer and the layers, on the bones the worn items name; the others stay the animation's. A
// clip of a set the item brought itself wins for the fingers it moves, by its share of the pose, so it fades in and
// out over the grip as it does over the body.
import { slerpInto } from './layers.js';

const FINGER = /^(left|right)(Thumb(Metacarpal|Proximal|Distal)|(Index|Middle|Ring|Little)(Proximal|Intermediate|Distal))$/;
const isTurn = (q) => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite);

/**
 * How the hand closes on an item worn in a state: the state's own `fingers`; else `attach.fingers` while the state
 * keeps the item on `attach.bone`; null in a state that moves it to another bone (stowed), and for a worn garment.
 * @param {any} manifest the item's vrmxw.json @param {string | null} [state] none: its first state
 * @returns {Record<string, number[]> | null}
 */
export function gripOf(manifest, state = null) {
  if (manifest?.kind !== 'pin') return null;
  const st = (manifest.states ?? []).find((s) => s.name === state) ?? manifest.states?.[0] ?? null;
  if (st?.fingers) return st.fingers;
  return (st?.bone ?? manifest.attach?.bone) === manifest.attach?.bone ? manifest.attach?.fingers ?? null : null;
}

/**
 * The fingers a worn list poses: bone → { q, item }. Two items naming one bone: the later in the list wins.
 * @param {{ id: string, state: string | null, manifest: any }[]} worn
 */
export function gripsOf(worn) {
  const out = new Map();
  for (const w of worn) for (const [bone, q] of Object.entries(gripOf(w.manifest, w.state) ?? {})) if (FINGER.test(bone) && isTurn(q)) out.set(bone, { q: [...q], item: w.id });
  return out;
}

/** The clips each item brought: item id → Set of clip sha256 (the sets marked `from` it, VRMX-W §12). */
export function clipsByItem(animations) {
  const out = new Map();
  for (const s of animations?.sets ?? []) {
    if (!s.from) continue;
    const own = out.get(s.from) ?? new Set();
    for (const list of Object.values(s.slots ?? {})) for (const e of list ?? []) if (e?.clip) own.add(e.clip);
    out.set(s.from, own);
  }
  return out;
}

/**
 * Pose the fingers. `ctrl.grip` (state) lists the bones held that nothing else writes (no clip animates them, or a
 * ragdoll has the body): they go back to rest here on the step they are let go, as the head does (restHead).
 * @param {any} ch a CharacterNode @param {{ mixed?: boolean }} [o] mixed: the mixer and the layers posed this step
 */
export function poseGrips(ch, { mixed = true } = {}) {
  const h = ch.vrm.humanoid, held = [];
  if (!h) return;
  for (const [bone, { q, item }] of ch.grips) {
    const n = h.getNormalizedBoneNode(bone);
    if (!n) continue;
    const t = mixed ? ownShare(ch, n.name, ch.itemClips.get(item)) : 0;
    if (t <= 0) n.quaternion.set(q[0], q[1], q[2], q[3]);
    else if (t < 1) { const b = n.quaternion, out = [0, 0, 0, 1]; slerpInto(out, 0, q[0], q[1], q[2], q[3], b.x, b.y, b.z, b.w, t); b.set(out[0], out[1], out[2], out[3]); }
    if (!mixed || !ch.animated.has(n.name)) held.push(bone);
  }
  for (const bone of ch.ctrl.grip ?? []) {
    if (ch.grips.has(bone)) continue;
    const n = h.getNormalizedBoneNode(bone);
    if (n && !(mixed && ch.animated.has(n.name))) n.quaternion.identity();
  }
  if (held.length) ch.ctrl.grip = held; else delete ch.ctrl.grip;
}

/** Of a bone's pose this step, the share an item's own clips made (0 to 1): the mixer's weights, then each layer over them. */
function ownShare(ch, node, own) {
  if (!own?.size) return 0;
  let all = 0, mine = 0;
  const add = (sha, w) => { if (w > 0 && ch.layers.tracksOf(sha).get(node)?.q) { all += w; if (own.has(sha)) mine += w; } };
  for (const [sha, a] of ch.actions) add(sha, a.weight);
  for (const [key, a] of ch.maskedActions) if (a.weight > 0 && a.getClip().tracks.some((t) => t.name === `${node}.quaternion`)) add(key.slice(0, key.indexOf('|')), a.weight);
  let share = mine / Math.max(1, all); // the mixer fills a bone's missing weight with its rest
  for (const p of ch.layers.plan) {
    if (!p.bones.some((b) => b.node.name === node)) continue;
    for (const g of p.groups) {
      let sum = 0, it = 0, any = false;
      for (const s of g.sources) { const moves = !!ch.layers.tracksOf(s.sha).get(node)?.q; sum += s.weight; if (moves) { any = true; if (own.has(s.sha)) it += s.weight; } }
      if (any && sum > 0) share += (it / sum - share) * Math.min(1, g.w);
    }
  }
  return Math.max(0, Math.min(1, share));
}

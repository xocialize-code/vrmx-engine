// Both hands on one thing (VRMX-A §8.4, `clips[].bothHands`): a sword's long hilt, a staff. The thing hangs on one hand,
// and the clip was made on one figure: on arms of another length its other hand lands beside the handle. Where the clip
// has the other hand, seen from the one that holds, is worked out on the clip's own skeleton, and the arm is bent until
// the hand is there on this body too. It goes by the share of the pose such clips have, so it fades with them.
import { Quaternion, Vector3 } from 'three';
import { twoBoneIK } from './ik.js';
import { sampleTrack, slerpInto } from './layers.js';

const ARM = ['Shoulder', 'UpperArm', 'LowerArm', 'Hand'];
const _p = new Vector3(), _q = new Quaternion(), _turn = new Quaternion(), _step = new Vector3(), _at = new Vector3(), _hold = new Quaternion(), _parent = new Quaternion();

/** Rest positions of a .vrma's own humanoid bones (m, its T-pose): bone → [x, y, z]. @param {any} gltf */
export function restOfClip(gltf) {
  const json = gltf.parser.json, bones = json.extensions?.VRMC_vrm_animation?.humanoid?.humanBones ?? {}, byIndex = new Map(), rest = {};
  for (const [o, a] of gltf.parser.associations) if (a?.nodes !== undefined && o.isObject3D) byIndex.set(a.nodes, o);
  gltf.scene.updateMatrixWorld(true);
  for (const [bone, { node }] of Object.entries(bones)) { const o = byIndex.get(node); if (o) rest[bone] = o.getWorldPosition(new Vector3()).toArray(); }
  return rest;
}

/** A hand in the clip at time t, in the axes of what both arms hang on: its place into p, its turn into q. */
function handAt(anim, side, t, p, q) {
  const rest = anim.rest, { rotation: turns } = anim.humanoidTracks, out = [0, 0, 0, 1];
  q.identity();
  let last = null;
  for (const part of ARM) {
    const bone = side + part, r = rest[bone];
    if (!r) continue; // shoulders are optional
    if (last) p.add(_step.set(r[0] - last[0], r[1] - last[1], r[2] - last[2]).applyQuaternion(q)); else p.fromArray(r);
    const track = turns.get(bone);
    if (track) { sampleTrack(track, t, out); q.multiply(_turn.set(out[0], out[1], out[2], out[3])); }
    last = r;
  }
}

/**
 * Where a clip has its other hand, seen from the hand that holds: { hand, at(t) → [x, y, z, qx, qy, qz, qw] }, or null
 * when the clip doesn't say that both hands are on one thing, or has no arms to work it out with.
 * @param {any} anim @param {any} meta the clip's record @param {boolean} vrm0 the body is a VRM 0.x, whose bones face the other way
 */
export function bothHandsOf(anim, meta, vrm0 = false) {
  const hand = meta?.bothHands;
  if (hand !== 'rightHand' && hand !== 'leftHand') return null;
  const side = hand.slice(0, -4), other = side === 'left' ? 'right' : 'left';
  if (!anim.rest || [side, other].some((s) => ARM.slice(1).some((b) => !anim.rest[s + b]))) return null;
  const pa = new Vector3(), qa = new Quaternion(), pb = new Vector3(), qb = new Quaternion(), f = vrm0 ? -1 : 1;
  return {
    hand,
    at(t) {
      handAt(anim, side, t, pa, qa); handAt(anim, other, t, pb, qb);
      qa.invert(); pb.sub(pa).applyQuaternion(qa); qb.premultiply(qa);
      return [f * pb.x, pb.y, f * pb.z, f * qb.x, qb.y, f * qb.z, qb.w];
    },
  };
}

/** Mix b into a by k: places linearly, turns along the shorter way. */
function blend(a, b, k) {
  const out = [0, 0, 0, 0, 0, 0, 1];
  for (let i = 0; i < 3; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  slerpInto(out, 3, a[3], a[4], a[5], a[6], b[3], b[4], b[5], b[6], k);
  return out;
}

/**
 * The other hand's place now and how much it counts: { hand, share, at } or null. Of the clips in the pose (the mixer's
 * weights, then each layer over them) those with both hands on something count by their weight on the other arm. Where
 * clips say so of different hands, the first one found decides.
 */
function wanted(ch) {
  const clips = ch.bothHands, h = ch.vrm.humanoid, says = (sources) => sources.map((s) => clips.get(s.sha)?.hand).find(Boolean);
  const mixed = [], layers = ch.layers.plan.filter((p) => p.blend !== 'additive'); // an additive layer moves the arms on from where they are
  for (const [sha, a] of ch.actions) if (a.weight > 0) mixed.push({ sha, time: a.time, weight: a.weight });
  for (const [key, a] of ch.maskedActions) if (a.weight > 0) mixed.push({ sha: key.slice(0, key.indexOf('|')), time: a.time, weight: a.weight });
  const hand = says(mixed) ?? layers.flatMap((p) => p.groups).map((g) => says(g.sources)).find(Boolean);
  if (!hand) return null;
  const arm = h.getNormalizedBoneNode(hand === 'rightHand' ? 'leftUpperArm' : 'rightUpperArm')?.name;
  let at = null, share = 0;
  /** these sources take `k` of the pose */
  const take = (sources, k) => {
    let all = 0, mine = 0, its = null;
    for (const s of sources) {
      if (!ch.layers.tracksOf(s.sha).get(arm)?.q) continue;
      all += s.weight;
      const b = clips.get(s.sha);
      if (b?.hand !== hand) continue;
      mine += s.weight;
      its = its ? blend(its, b.at(s.time), s.weight / mine) : b.at(s.time);
    }
    if (!(all > 0)) return;
    const was = share * (1 - k), add = (mine / all) * k;
    if (its) at = at && was > 0 ? blend(at, its, add / (was + add)) : its;
    share = was + add;
  };
  take(mixed, 1);
  for (const p of layers) if (p.bones.some((b) => b.node.name === arm)) for (const g of p.groups) take(g.sources, Math.min(1, g.w));
  return share > 1e-4 && at ? { hand, share: Math.min(1, share), at } : null;
}

/**
 * Put the other hand where the clip has it on what the first one holds. After the mixer, the layers and a hand's reach.
 * @param {any} ch a CharacterNode @param {(side: string) => number} free how much of a hand is its own (a reach takes it away)
 */
export function keepBothHands(ch, free = () => 1) {
  if (!ch.bothHands.size) return;
  const w = wanted(ch);
  if (!w) return;
  const h = ch.vrm.humanoid, side = w.hand === 'rightHand' ? 'left' : 'right', share = w.share * free(side);
  const holds = h.getNormalizedBoneNode(w.hand), [up, lo, hd] = ARM.slice(1).map((b) => h.getNormalizedBoneNode(side + b));
  if (share <= 0 || !holds || !up || !lo || !hd) return;
  holds.updateWorldMatrix(true, false);
  holds.getWorldQuaternion(_hold);
  const target = _p.fromArray(w.at).applyQuaternion(_hold).add(holds.getWorldPosition(_at)).clone();
  twoBoneIK(up, lo, hd, target, { weight: share, pole: ch.object3d.localToWorld(new Vector3(side === 'right' ? -1 : 1, -0.5, -1)) });
  if (!ch.animated.has(hd.name)) return; // nothing would turn it back afterwards
  _q.set(w.at[3], w.at[4], w.at[5], w.at[6]).premultiply(_hold).premultiply(lo.getWorldQuaternion(_parent).invert());
  const b = hd.quaternion, out = [0, 0, 0, 1];
  slerpInto(out, 0, b.x, b.y, b.z, b.w, _q.x, _q.y, _q.z, _q.w, share);
  b.set(out[0], out[1], out[2], out[3]);
  hd.updateWorldMatrix(false, true);
}

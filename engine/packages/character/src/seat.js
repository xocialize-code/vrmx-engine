// Sitting (VRMX-I §8.2). A seat's point is a little above the seat, at the middle of who sits there. Whoever sits has the
// hip joint over the point and the underside of the body just under it, whatever the size of the body and whatever the
// clip: the clip says how far its hips are from the character's own origin, and the body how much of it is under the hip
// joint. Feet that would go through the ground are put on it and the knees come up; feet just over it come down to it, and
// those farther up hang.
import { Matrix4, Vector3 } from 'three';

/** How far under the seat's point the body ends (m): makers put the point 0 to 4 cm above the seat, most of them 2 to 3. */
const UNDER = 0.025;
/**
 * From the hip joint down to what somebody sits on, with the thighs level, by how high the hips are when standing (m).
 * Measured on the skin of seven bodies from 1.2 to 1.9 m tall, broad and slim ones among them: within 6 mm.
 */
export const fleshUnderHips = (standing) => 0.056 + 0.08 * standing;
/** How far a foot comes up to stand on the ground, and how far down to reach it (m). Up by more, it would be on an obstacle. */
const LIFT = 0.4, REACH = 0.04;
/** What is less than this under the seat's point is the seat itself (m), under the feet of somebody whose legs are shorter than it is deep. */
const SEAT = 0.08;
/** Where the hips are, seated, for a character without a sitting clip (m over its feet). */
const NO_CLIP = 0.5;

const _m = new Matrix4(), _v = new Vector3(), _foot = new Vector3();

/** A point given in `from`'s space, in the space of the node the character hangs on. Only their own transforms count, so it is the same wherever the character stands. */
function inNode(ch, from, v) {
  for (let o = from; o && o !== ch.object3d; o = o.parent) { _m.compose(o.position, o.quaternion, o.scale); v.applyMatrix4(_m); }
  return v;
}

/** Which clip shows the character seated: the seat's own loop, else the end of the one that sits down. → { sha, end } or null */
function seatedClip(ch) {
  const of = (slot) => ch.graph?.slots?.[slot]?.clips?.[0]?.clip;
  const idle = of('sitIdle');
  if (idle && ch.actions.has(idle)) return { sha: idle, end: false };
  const sit = of('sit');
  return sit && ch.actions.has(sit) ? { sha: sit, end: true } : null;
}

/**
 * Where a seat's point is, seen from the character's node, while it sits there: [x, y, z], facing +Z. A function of the
 * body and its clips, so it isn't in the snapshot.
 */
export function seatOffset(ch) {
  const h = ch.vrm.humanoid, hips = h?.getNormalizedBoneNode('hips');
  if (!hips) return [0, NO_CLIP, 0];
  const clip = seatedClip(ch), key = clip?.sha ?? '';
  const known = ch.seatOffsets.get(key);
  if (known) return known;
  const rest = h.normalizedRestPose.hips.position;
  const standing = inNode(ch, hips.parent, _v.fromArray(rest)).y - ch.vrm.scene.position.y;
  let at = [0, NO_CLIP, 0];
  if (clip) {
    const track = ch.actions.get(clip.sha).getClip().tracks.find((t) => t.name === `${hips.name}.position`);
    if (track) {
      const i = clip.end ? track.values.length - 3 : 0;
      const p = inNode(ch, hips.parent, _v.set(track.values[i], track.values[i + 1], track.values[i + 2]));
      at = [p.x, p.y - fleshUnderHips(standing) + UNDER, p.z];
    }
  }
  ch.seatOffsets.set(key, at);
  return at;
}

/** Put the character on a seat's point (a node, facing its +Z). */
export function placeOnSeat(ch, point) {
  point.updateWorldMatrix(true, false);
  const e = point.matrixWorld.elements, yaw = Math.atan2(e[8], e[10]), [x, y, z] = seatOffset(ch);
  const s = Math.sin(yaw), c = Math.cos(yaw);
  ch.placeAt(e[12] - (c * x + s * z), e[13] - y, e[14] - (c * z - s * x), yaw);
}

/** How high an ankle is over the sole of its foot, in this body (m). */
function ankleOver(ch, side) {
  const key = `${side}Foot`, known = ch.seatOffsets.get(key);
  if (known !== undefined) return known;
  const rest = ch.vrm.humanoid.normalizedRestPose, at = _foot.set(0, 0, 0);
  for (const b of ['hips', `${side}UpperLeg`, `${side}LowerLeg`, `${side}Foot`]) at.add(_v.fromArray(rest[b]?.position ?? [0, 0, 0]));
  const over = inNode(ch, ch.vrm.humanoid.getNormalizedBoneNode('hips').parent, at).y - ch.vrm.scene.position.y;
  ch.seatOffsets.set(key, over);
  return over;
}

/**
 * Seated: how far each foot has to move to stand on the ground (m): up is more than 0; 0 where it hangs free. The rays start
 * at the height of the seat, so a table over the knees doesn't count. Where something stands in a foot's place (the foot
 * of a table), the ground under the other one counts.
 */
export function seatedFeet(ch) {
  const h = ch.vrm.humanoid, top = ch.object3d.position.y + seatOffset(ch)[1];
  const feet = ['left', 'right'].map((side) => {
    const f = h.getNormalizedBoneNode(`${side}Foot`);
    if (!f) return null;
    f.updateWorldMatrix(true, false);
    const e = f.matrixWorld.elements, sole = e[13] - ankleOver(ch, side), from = Math.min(top, sole + 0.6);
    const hit = ch.physics.world.raycast([e[12], from, e[14]], [0, -1, 0], from - sole + REACH, { excludeBody: ch.body });
    if (!hit) return { sole, ground: null, blocked: false };
    const ground = hit.point[1], blocked = hit.distance < 1e-3 || ground > top - SEAT || ground > sole + LIFT;
    return { sole, ground: blocked ? null : ground, blocked };
  });
  return feet.map((f, i) => {
    if (!f) return 0;
    const ground = f.blocked ? feet[1 - i]?.ground ?? null : f.ground;
    const by = ground === null ? 0 : ground - f.sole;
    return by >= -REACH && by <= LIFT && Math.abs(by) > 0.002 ? by : 0;
  });
}

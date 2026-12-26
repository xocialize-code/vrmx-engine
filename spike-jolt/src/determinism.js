// The gate: the November spike timed Jolt and never hashed it. The same level as that spike (ground, walls, stairs, a ramp,
// 300 boxes), a door on a motor and a character on the scripted path, 600 steps. Hashed every step; a save in the middle
// goes into a world built anew.
import { groundMesh, fixedBoxes, dynamicBoxes, DOOR, PLAYER, scriptedInput } from '../../spike-physics/web/src/sim/level.js';
import { JoltWorld } from './jolt-world.js';

const arr = (o) => [o.x, o.y, o.z], arr4 = (o) => [o.x, o.y, o.z, o.w], full = (h) => [h.x * 2, h.y * 2, h.z * 2];

export function build(J) {
  const w = new JoltWorld(J), g = groundMesh();
  w.body('fixed', { shape: 'trimesh', vertices: g.vertices, indices: g.indices });
  for (const b of fixedBoxes()) w.body('fixed', { shape: 'box', size: full(b.half) }, { p: arr(b.pos), q: arr4(b.rot) });
  const moving = dynamicBoxes(300).map((b) => w.body('dynamic', { shape: 'box', size: full(b.half) }, { p: arr(b.pos) }));
  // the door: a leaf on a hinge with limits and a position motor
  const h = DOOR.hinge, e = DOOR.halfExtents, post = w.body('fixed', { shape: 'box', size: [0.02, 0.02, 0.02] }, { p: [h.x, h.y + 1.3, h.z] });
  const leaf = w.body('dynamic', { shape: 'box', size: full(e), p: [e.x + 0.02, 0, 0] }, { p: arr(h), mass: 12, angularDamping: 0.5 });
  const c = new J.HingeConstraintSettings(); c.mSpace = J.EConstraintSpace_WorldSpace;
  c.mPoint1 = c.mPoint2 = w.rv(arr(h)); c.mHingeAxis1 = c.mHingeAxis2 = w.v([0, 1, 0]); c.mNormalAxis1 = c.mNormalAxis2 = w.v([1, 0, 0]);
  c.mLimitsMin = -1.6; c.mLimitsMax = 1.6; c.mMotorSettings.mSpringSettings.mFrequency = 2; c.mMotorSettings.mSpringSettings.mDamping = 1;
  const hinge = J.castObject(c.Create(post, leaf), J.HingeConstraint); w.system.AddConstraint(hinge); hinge.SetMotorState(J.EMotorState_Position);
  const her = w.character(arr(PLAYER.start), { height: 1.7 });
  w.system.OptimizeBroadPhase();
  return { w, moving, leaf, hinge, her };
}

export function advance(s, step) {
  const i = scriptedInput(step), at = s.her.at, near = Math.abs(at[0] - DOOR.sensor.center.x) < 1.6 && Math.abs(at[2] - DOOR.sensor.center.z) < 2.2;
  s.hinge.SetTargetAngle(near ? DOOR.openAngle : 0); if (near) s.w.bi.ActivateBody(s.leaf.GetID());
  s.her.move(i.x * PLAYER.speed, i.z * PLAYER.speed, i.jump ? PLAYER.jump : 0);
  s.w.step();
}

export function hash(s, h = 0x811c9dc5) {
  const out = []; for (const b of s.moving) out.push(...s.w.pose(b)); out.push(...s.w.pose(s.leaf), ...s.her.at);
  const bytes = new Uint8Array(Float32Array.from(out).buffer); for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return h >>> 0;
}
const hex = (n) => (n >>> 0).toString(16).padStart(8, '0');

export function gate(J, now = () => 0) {
  const out = {}, run = (from, until, s, each) => { const hs = []; for (let k = from; k < until; k++) { advance(s, k); hs.push(hash(s)); each?.(k); } return hs; };
  const a = build(J), first = run(0, 600, a); out.final = hex(first.at(-1)); out.chain = hex(first.reduce((h, x) => Math.imul(h ^ x, 0x01000193), 0x811c9dc5));
  out.at = { 60: hex(first[59]), 300: hex(first[299]) }; out.player = a.her.at.map((x) => +x.toFixed(4)); out.boxesAwake = a.w.system.GetNumActiveBodies(J.EBodyType_RigidBody); a.w.free();
  const b = build(J), second = run(0, 600, b); out.sameTwice = second.every((x, i) => x === first[i]); b.w.free();
  const c = build(J); run(0, 300, c); let t = now(); const bytes = c.w.save(); out.saveMs = +(now() - t).toFixed(2); out.saveBytes = bytes.length;
  // into the world that made it, run further on first
  run(300, 360, c); out.restoredSelf = c.w.load(bytes); const again = run(300, 600, c); out.replaySame = again.every((x, i) => x === first[300 + i]); c.w.free();
  // into a world built anew, as loading a save does
  const d = build(J); t = now(); out.restoredNew = d.w.load(bytes); out.loadMs = +(now() - t).toFixed(2);
  const anew = run(300, 600, d); out.replayNew = anew.every((x, i) => x === first[300 + i]); out.replayNewFirstDifference = out.replayNew ? null : 300 + anew.findIndex((x, i) => x !== first[300 + i]); d.w.free();
  return out;
}

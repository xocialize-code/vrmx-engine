// Ragdolls, the PRD's one named reason to move to Jolt (§5.4: "powered ragdoll is the Jolt trigger"). The engine's humanoid
// table (@vrmxg/character ragdoll.js: 11 parts, its joints, limits and mass shares) on a plain 1.6 m figure in a T-pose.
import { installPortableMath } from '@vrmxg/dmath';
import { loadRapier, PhysicsWorld, buildRagdoll, settleRagdoll } from '../../engine/packages/physics/src/index.js';
import initJolt from 'jolt-physics';
import { JoltWorld, CHARACTER, DT } from './jolt-world.js';
installPortableMath(); const R = await loadRapier(), J = await initJolt();

const S = Math.SQRT1_2, I = [0, 0, 0, 1], NEG_Y = [0, 0, -S, S], POS_Y = [0, 0, S, S], SIDE = [0, 0, -S, S];
const down = (len, r) => ({ shape: 'capsule', radius: r, height: len + r, p: [0, -len / 2, 0] }), out = (len, r, d) => ({ shape: 'capsule', radius: r, height: len + r, p: [d * len / 2, 0, 0], q: SIDE });
const ball = (x, y, z) => ({ type: 'ball', rest: I, limits: { x, y, z } }), hinge = (align, range) => ({ type: 'hinge', rest: I, align, range });
const T = [
  ['hips', -1, [0, 0.9, 0], { shape: 'capsule', radius: 0.1, height: 0.28, q: SIDE }, 0.15], ['spine', 0, [0, 1, 0], { shape: 'capsule', radius: 0.1, height: 0.4, p: [0, 0.17, 0] }, 0.3, ball([-0.45, 0.9], [-0.6, 0.6], [-0.45, 0.45])],
  ['head', 1, [0, 1.4, 0], { shape: 'sphere', radius: 0.1, p: [0, 0.1, 0] }, 0.08, ball([-0.7, 0.8], [-1, 1], [-0.5, 0.5])],
  ['leftUpperArm', 1, [0.15, 1.32, 0], out(0.25, 0.045, 1), 0.03, ball([-1.2, 1.2], [-1.6, 0.9], [-1.6, 1.4])], ['leftLowerArm', 3, [0.4, 1.32, 0], out(0.28, 0.035, 1), 0.025, hinge(NEG_Y, [-0.05, 2.5])],
  ['rightUpperArm', 1, [-0.15, 1.32, 0], out(0.25, 0.045, -1), 0.03, ball([-1.2, 1.2], [-0.9, 1.6], [-1.4, 1.6])], ['rightLowerArm', 5, [-0.4, 1.32, 0], out(0.28, 0.035, -1), 0.025, hinge(POS_Y, [-0.05, 2.5])],
  ['leftUpperLeg', 0, [0.09, 0.86, 0], down(0.38, 0.07), 0.1, ball([-1.9, 0.5], [-0.6, 0.6], [-0.35, 1])], ['leftLowerLeg', 7, [0.09, 0.48, 0], down(0.4, 0.05), 0.06, hinge(I, [-0.05, 2.6])],
  ['rightUpperLeg', 0, [-0.09, 0.86, 0], down(0.38, 0.07), 0.1, ball([-1.9, 0.5], [-0.6, 0.6], [-1, 0.35])], ['rightLowerLeg', 9, [-0.09, 0.48, 0], down(0.4, 0.05), 0.06, hinge(I, [-0.05, 2.6])],
];
const sum = T.reduce((a, r) => a + r[4], 0), figure = (lift = 0) => T.map(([name, parent, p, shape, m, joint]) => ({ name, parent, p: [p[0], p[1] + lift, p[2]], q: I, shape, mass: 60 * m / sum, joint }));
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const inv = (a) => [-a[0], -a[1], -a[2], a[3]], rot = (a, v) => { const r = qmul(qmul(a, [...v, 0]), inv(a)); return [r[0], r[1], r[2]]; };
const about = (axis, a) => { const s = Math.sin(a / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)]; };
const between = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(qmul(inv(a), b)[3])));

function onRapier(lift, { held = false, mended = false } = {}) {
  const w = new PhysicsWorld(R), g = w.createBody({ type: 'fixed' }); w.createCollider(g, { shape: 'box', size: [40, 1, 40], p: [0, -0.5, 0] });
  const parts = figure(lift), rd = buildRagdoll(w, parts, { iterations: 4 }), raw = w.world.impulseJoints.raw, X = R.JointAxis.AngX, Y = R.JointAxis.AngY, Z = R.JointAxis.AngZ;
  if (held) w.world.getRigidBody(rd.bodies[0]).setBodyType(R.RigidBodyType.Fixed, true);
  return {
    shove: (v) => w.applyImpulse(rd.bodies[1], v), step: () => w.step(), settle: () => mended && settleRagdoll(w, rd), q: (i) => w.bodyPose(rd.bodies[i]).q, asleep: () => rd.bodies.every((b) => w.isSleeping(b)),
    speed: (i) => { const { lv, av } = w.bodyMotion(rd.bodies[i]); return [Math.hypot(...lv), Math.hypot(...av)]; },
    // one position motor on each axis, through the raw joint set as the adapter does for limits
    drive: (i, axis, angle, hz) => { const k = (2 * Math.PI * hz) ** 2, d = 4 * Math.PI * hz, h = rd.joints[i - 1]; if (T[i][5].type === 'hinge') raw.jointConfigureMotorPosition(h, X, angle, k, d); else [X, Y, Z].forEach((ax, n) => raw.jointConfigureMotorPosition(h, ax, axis[n] * angle, k, d)); w.world.getRigidBody(rd.bodies[i]).wakeUp(); },
    free: () => w.free(),
  };
}
function onJolt(lift, { held = false } = {}) {
  const w = new JoltWorld(J); w.body('fixed', { shape: 'box', size: [40, 1, 40] }, { p: [0, -0.5, 0] });
  const parts = figure(lift), E = { x: J.SixDOFConstraintSettings_EAxis_RotationX, y: J.SixDOFConstraintSettings_EAxis_RotationY, z: J.SixDOFConstraintSettings_EAxis_RotationZ };
  const bodies = parts.map((p, i) => w.body(held && i === 0 ? 'fixed' : 'dynamic', p.shape, { p: p.p, mass: p.mass, friction: 0.8, linearDamping: 0.05, angularDamping: 0.6, layer: CHARACTER })), joints = [null];
  parts.forEach((p, i) => {
    if (!i) return; const c = new J.SixDOFConstraintSettings(), a = p.joint.align ?? I; c.mSpace = J.EConstraintSpace_WorldSpace; c.mPosition1 = c.mPosition2 = w.rv(p.p); c.mAxisX1 = c.mAxisX2 = w.v(rot(a, [1, 0, 0])); c.mAxisY1 = c.mAxisY2 = w.v(rot(a, [0, 1, 0])); c.mSwingType = J.ESwingType_Pyramid;
    for (const t of [J.SixDOFConstraintSettings_EAxis_TranslationX, J.SixDOFConstraintSettings_EAxis_TranslationY, J.SixDOFConstraintSettings_EAxis_TranslationZ]) c.MakeFixedAxis(t);
    if (p.joint.type === 'hinge') { c.SetLimitedAxis(E.x, ...p.joint.range); c.MakeFixedAxis(E.y); c.MakeFixedAxis(E.z); } else for (const k of ['x', 'y', 'z']) c.SetLimitedAxis(E[k], ...p.joint.limits[k]);
    const j = J.castObject(c.Create(bodies[p.parent], bodies[i]), J.SixDOFConstraint); w.system.AddConstraint(j); joints.push(j);
  });
  return {
    shove: (v) => w.bi.AddImpulse(bodies[1].GetID(), w.v(v)), step: () => w.step(), settle: () => {}, q: (i) => w.pose(bodies[i]).slice(3), asleep: () => bodies.every((b) => !b.IsActive()),
    speed: (i) => { const l = bodies[i].GetLinearVelocity(), lin = Math.hypot(l.GetX(), l.GetY(), l.GetZ()), a = bodies[i].GetAngularVelocity(); return [lin, Math.hypot(a.GetX(), a.GetY(), a.GetZ())]; },
    drive: (i, axis, angle, hz) => { const j = joints[i]; for (const k of ['x', 'y', 'z']) { if (j.GetMotorState(E[k]) === J.EMotorState_Position) continue; const m = j.GetMotorSettings(E[k]); m.mSpringSettings.mFrequency = hz; m.mSpringSettings.mDamping = 1; if (T[i][5].type === 'ball' || k === 'x') j.SetMotorState(E[k], J.EMotorState_Position); } const ax = T[i][5].type === 'hinge' ? rot(T[i][5].align ?? I, [1, 0, 0]) : axis, q = w.q(about(ax, angle)); j.SetTargetOrientationBS(q); J.destroy(q); w.bi.ActivateBody(bodies[i].GetID()); },
    free: () => w.free(),
  };
}
const make = { rapier: (l, o) => onRapier(l, o), 'engine (opens limits, damps)': (l, o) => onRapier(l, { ...o, mended: true }), jolt: onJolt };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, f = (x, n = 2) => +x.toFixed(n);

/** 20 falls of ten seconds with the joints' limits on: does the body come to lie still? */
export function falls(name) {
  const t = [], late = []; let asleep = 0, broke = 0;
  for (const lift of [0.02, 0.6]) for (const push of [30, 45]) for (const [x, z] of [[1, 0], [0, 1], [0, -1], [0.6, 0.8], [-0.8, 0.6]]) {
    const s = make[name](lift), n = T.length; let still = 0, at = null, worst = 0; for (let k = 0; k < 10; k++) s.step(); s.shove([x * push, 0, z * push]);
    for (let k = 0; k < 600; k++) { s.step(); const trunk = Math.max(s.speed(0)[0], s.speed(1)[0]); still = trunk < 0.15 ? still + 1 : 0; if (still === 20 && at === null && k > 40) { at = k; s.settle(); } if (k >= 540) for (let i = 0; i < n; i++) worst = Math.max(worst, s.speed(i)[1]); }
    if (at !== null) t.push(at / 60); late.push(worst); if (s.asleep()) asleep++; if (worst > 100 || Number.isNaN(worst)) broke++; s.free();
  }
  late.sort((a, b) => a - b); return { settledOf20: t.length, meanSecondsToLieStill: f(mean(t)), spinInTheLastSecond_radPerS: { median: f(late[10], 3), worst: f(late.at(-1), 3) }, fullyAsleepAfter10s: `${asleep} of 20`, blewUp: broke };
}

/** Powered: the hips held, every joint's motor told a pose, gravity on. Degrees off the pose, standing and then following a wave. */
export function powered(name, hz) {
  const X = [1, 0, 0], Z = [0, 0, 1], pose = { 1: [X, 0.2], 2: [X, 0.2], 3: [Z, -1.2], 4: [X, 0.8], 5: [Z, 1.2], 6: [X, 0.8], 7: [X, -0.8], 8: [X, 1], 9: [X, -0.3], 10: [X, 0.5] };
  const s = make[name](0.5, { held: true }), wants = (i, wave) => pose[i][1] * (1 + wave), off = (wave) => Object.keys(pose).map(Number).map((i) => { const ax = T[i][5].type === 'hinge' ? rot(T[i][5].align ?? I, X) : pose[i][0]; return between(qmul(inv(s.q(T[i][1])), s.q(i)), about(ax, wants(i, wave))) * 57.29578; });
  const tell = (wave) => { for (const i of Object.keys(pose).map(Number)) s.drive(i, pose[i][0], wants(i, wave), hz); };
  for (let k = 0; k < 180; k++) { tell(0); s.step(); } const held = off(0), wave = []; for (let k = 0; k < 240; k++) { const a = 0.3 * Math.sin(k * DT * 2 * Math.PI * 0.5); tell(a); s.step(); wave.push(...off(a)); }
  s.free(); return { motorHz: hz, heldPose_degOff: { mean: f(mean(held)), worst: f(Math.max(...held)) }, following_degOff: { mean: f(mean(wave)), worst: f(Math.max(...wave)) } };
}

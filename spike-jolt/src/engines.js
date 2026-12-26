// The same small stage on three footings: `rapier` (0.21 as it comes), `engine` (@vrmxg/physics: Rapier with our mends) and
// `jolt` (CharacterVirtual as it comes). y is up, she walks along x and z in metres a second.
import { installPortableMath } from '@vrmxg/dmath';
import { loadRapier, PhysicsWorld } from '../../engine/packages/physics/src/index.js';
import initJolt from 'jolt-physics';
import { JoltWorld, DT } from './jolt-world.js';

installPortableMath();
const R = await loadRapier(), J = await initJolt();

function rapierStage(mended) {
  const w = new PhysicsWorld(R);
  return {
    body: (type, shape, { p, mass, friction, angularDamping } = {}) => { const b = w.createBody({ type, p, angularDamping }); w.createCollider(b, { ...shape, mass, friction }); return b; },
    walker(at0) {
      const at = [...at0], body = w.createBody({ type: 'kinematic', p: at }), col = w.createCollider(body, { shape: 'capsule', radius: 0.3, height: 1.6 });
      let vy = 0, move;
      if (mended) { const k = w.createCharacterController(); move = (d) => k.move(col, d); }
      else {
        const k = w.world.createCharacterController(0.02); k.setMaxSlopeClimbAngle(Math.PI / 4); k.setMinSlopeSlideAngle(Math.PI / 6); k.enableAutostep(0.35, 0.2, true); k.enableSnapToGround(0.3); k.setApplyImpulsesToDynamicBodies(true); k.setCharacterMass(70);
        move = (d) => { k.computeColliderMovement(w.world.getCollider(col), { x: d[0], y: d[1], z: d[2] }, R.QueryFilterFlags.EXCLUDE_SENSORS); const m = k.computedMovement(); return { movement: [m.x, m.y, m.z], grounded: k.computedGrounded() }; };
      }
      return { move(vx, vz) { vy -= 9.81 * DT; const { movement: m, grounded } = move([vx * DT, vy * DT, vz * DT]); for (let i = 0; i < 3; i++) at[i] += m[i]; if (grounded) vy = 0; w.world.getRigidBody(body).setNextKinematicTranslation({ x: at[0], y: at[1], z: at[2] }); }, get at() { return at; }, get feet() { return at[1] - 0.8; } };
    },
    van() {
      const c = w.createBody({ type: 'dynamic', p: [0, 0.6, 0], angularDamping: 0.5 }); w.createCollider(c, { shape: 'box', size: [1.6, 1.4, 3], p: [0, 0.5, 0], mass: 900 });
      const at = [[-0.7, 0, 1], [0.7, 0, 1], [-0.7, 0, -1], [0.7, 0, -1]], v = w.createVehicle(c, { wheels: at.map((p) => ({ at: p, radius: 0.3, rest: 0.25 })) });
      return { body: c, parked: () => v.update(DT, at.map(() => ({ brake: 25 }))) };
    },
    // the lid: closed it lies flat, its hinge along x at its back edge; a turn below 0 lifts its front
    lid(strong, target) {
      const box = w.createBody({ type: 'fixed', p: [0, 0.5, 0] }), lid = w.createBody({ type: 'dynamic', p: [0, 0.5, 0] }); w.createCollider(lid, { shape: 'box', size: [0.8, 0.05, 0.5], p: [0, 0.025, 0.25], mass: 3 });
      w.createRevolute(box, lid, { axis: [1, 0, 0], limits: [-1.9, 0], motor: { target, stiffness: strong ? 600 : 60, damping: strong ? 60 : 10 }, contacts: false });
      return { angle: () => { const q = w.bodyPose(lid).q; return 2 * Math.atan2(q[0], q[3]); } };
    },
    step: () => w.step(), pos: (b) => w.bodyPose(b).p, awake: () => { let n = 0; w.forEachAwakeBody(() => n++); return n; }, free: () => w.free(),
  };
}

function joltStage({ strength = 100, inner = true, sleep } = {}) {
  const w = new JoltWorld(J);
  if (sleep) { const p = w.system.GetPhysicsSettings(); p.mPointVelocitySleepThreshold = sleep; w.system.SetPhysicsSettings(p); }
  return {
    body: (type, shape, o) => w.body(type, shape, o),
    walker: (at) => { const c = w.character(at, { strength, inner }); return { move: (vx, vz) => c.move(vx, vz), get at() { return c.at; }, get feet() { return c.feet; } }; },
    van() {
      const body = w.body('dynamic', { shape: 'box', size: [1.6, 1.4, 3], p: [0, 0.5, 0] }, { p: [0, 0.6, 0], mass: 900, angularDamping: 0.5 }), s = new J.VehicleConstraintSettings(), k = new J.WheeledVehicleControllerSettings();
      s.mWheels.clear();
      for (const [x, z] of [[0.7, 1], [-0.7, 1], [0.7, -1], [-0.7, -1]]) { const x1 = new J.WheelSettingsWV(); x1.mPosition = w.v([x, 0.25, z]); x1.mRadius = 0.3; x1.mWidth = 0.15; x1.mSuspensionMinLength = 0.1; x1.mSuspensionMaxLength = 0.4; s.mWheels.push_back(x1); }
      s.mController = k; const d = new J.VehicleDifferentialSettings(); d.mLeftWheel = 0; d.mRightWheel = 1; k.mDifferentials.clear(); k.mDifferentials.push_back(d);
      const v = new J.VehicleConstraint(body, s); v.SetVehicleCollisionTester(new J.VehicleCollisionTesterRay(1)); w.system.AddConstraint(v); w.system.AddStepListener(new J.VehicleConstraintStepListener(v));
      const ctl = J.castObject(v.GetController(), J.WheeledVehicleController); return { body, parked: () => ctl.SetDriverInput(0, 0, 1, 1) };
    },
    lid(strong, target) {
      const box = w.body('fixed', { shape: 'box', size: [0.02, 0.02, 0.02] }, { p: [2, 0.5, 0] }), lid = w.body('dynamic', { shape: 'box', size: [0.8, 0.05, 0.5], p: [0, 0.025, 0.25] }, { p: [0, 0.5, 0], mass: 3 }), c = new J.HingeConstraintSettings();
      c.mSpace = J.EConstraintSpace_WorldSpace; c.mPoint1 = c.mPoint2 = w.rv([0, 0.5, 0]); c.mHingeAxis1 = c.mHingeAxis2 = w.v([1, 0, 0]); c.mNormalAxis1 = c.mNormalAxis2 = w.v([0, 0, 1]); c.mLimitsMin = -1.9; c.mLimitsMax = 0;
      // the same spring as a frequency: sqrt(60) rad/s is 1.2 Hz, sqrt(600) 3.9 Hz; damping / (2 sqrt(k)) is 0.65 and 1.22
      c.mMotorSettings.mSpringSettings.mFrequency = strong ? 3.9 : 1.23; c.mMotorSettings.mSpringSettings.mDamping = strong ? 1.22 : 0.65;
      const h = J.castObject(c.Create(box, lid), J.HingeConstraint); w.system.AddConstraint(h); h.SetMotorState(J.EMotorState_Position); h.SetTargetAngle(target);
      return { angle: () => h.GetCurrentAngle() };
    },
    step: () => w.step(), pos: (b) => w.pose(b).slice(0, 3), awake: () => w.system.GetNumActiveBodies(J.EBodyType_RigidBody), free: () => w.free(),
  };
}
export const stages = { rapier: () => rapierStage(false), engine: () => rapierStage(true), jolt: () => joltStage(), 'jolt, no inner body': () => joltStage({ inner: false }), 'jolt, 400 N': () => joltStage({ strength: 400 }), 'jolt, sleeps below 0.1 m/s': () => joltStage({ sleep: 0.1 }), 'jolt, sleeps below 0.3 m/s': () => joltStage({ sleep: 0.3 }) };

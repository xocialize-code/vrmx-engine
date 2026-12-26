// PhysicsWorld: the engine-neutral adapter (physics-engine-research.md), implemented on Rapier. Engine
// code talks to this, never to Rapier, so Jolt (or Box3D) stays a swap rather than a rewrite. Plain
// arrays in and out ([x, y, z], [x, y, z, w]); handles are opaque numbers (Rapier's are bit-cast
// floats: use them as keys, never print them).
import { DT } from '@vrmxg/core';
import { Layers } from './layers.js';

const v = (a) => ({ x: a[0], y: a[1], z: a[2] });
const q = (a) => ({ x: a[0], y: a[1], z: a[2], w: a[3] });
const arr3 = (o) => [o.x, o.y, o.z];
const arr4 = (o) => [o.x, o.y, o.z, o.w];

/** How far the edges of a loose cylinder are rounded, in metres (looseCylinder). */
const LOOSE_EDGE = 0.00031;

/**
 * @typedef {object} ShapeSpec
 * @property {'box'|'sphere'|'capsule'|'cylinder'|'convex'|'trimesh'} shape
 * @property {number[]} [size] box: full extents in metres (as glTF KHR shapes; Rapier takes half)
 * @property {number} [radius] sphere, capsule, cylinder
 * @property {number} [height] capsule (total, caps included, as Godot), cylinder
 * @property {Float32Array} [vertices] convex, trimesh
 * @property {Uint32Array} [indices] trimesh
 */

export class PhysicsWorld {
  /**
   * @param {any} R initialised Rapier module (loadRapier())
   * @param {{ gravity?: number[], layers?: Layers, substeps?: number }} [opts]
   */
  constructor(R, { gravity = [0, -9.81, 0], layers = new Layers(), substeps = 1 } = {}) {
    this.R = R;
    this.layers = layers;
    this.substeps = substeps;
    this.world = new R.World(v(gravity));
    this.world.timestep = DT / substeps;
    this.events = new R.EventQueue(true);
    /**
     * Debug draw's ray tap: called with (origin, dir, maxDistance, distance | null) for every raycast
     * when set. Presentation only: it must record, never change the world.
     * @type {null | ((origin: number[], dir: number[], maxDistance: number, distance: number | null) => void)}
     */
    this.onRay = null;
    /** Character controllers made by createCharacterController (rebuilt after restore). */
    this.controllers = new Set();
  }

  // ---------------------------------------------------------------- bodies, colliders, joints

  /**
   * @param {{ type?: 'dynamic'|'kinematic'|'fixed', p?: number[], q?: number[], linearDamping?: number, angularDamping?: number, ccd?: boolean, iterations?: number }} spec
   *   iterations: extra solver iterations for the island this body is in (a ragdoll's long chain of joints), not the world's
   * @returns {number} body handle
   */
  createBody({ type = 'dynamic', p = [0, 0, 0], q: rot = [0, 0, 0, 1], linearDamping = 0, angularDamping = 0, ccd = false, iterations = 0 }) {
    const R = this.R;
    const desc = type === 'fixed' ? R.RigidBodyDesc.fixed() : type === 'kinematic' ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic();
    desc.setTranslation(p[0], p[1], p[2]).setRotation(q(rot)).setLinearDamping(linearDamping).setAngularDamping(angularDamping).setCcdEnabled(ccd);
    if (iterations > 0) desc.setAdditionalSolverIterations(iterations);
    // A kinematic body is moved by its node every step; once asleep, Rapier ignores its next pose and its
    // collider stays behind (a character standing still for a second then can't walk).
    if (type === 'kinematic') desc.setCanSleep(false);
    return this.world.createRigidBody(desc).handle;
  }

  /** @param {ShapeSpec} s */
  shapeDesc(s) {
    const R = this.R;
    switch (s.shape) {
      case 'box': { const z = s.size ?? [1, 1, 1]; return R.ColliderDesc.cuboid(z[0] / 2, z[1] / 2, z[2] / 2); }
      case 'sphere': return R.ColliderDesc.ball(s.radius ?? 0.5);
      case 'capsule': { const r = s.radius ?? 0.3; return R.ColliderDesc.capsule(Math.max(0, (s.height ?? 1.8) / 2 - r), r); }
      case 'cylinder': return R.ColliderDesc.cylinder((s.height ?? 1) / 2, s.radius ?? 0.5);
      case 'convex': if (!s.vertices) throw new Error('convex collider needs vertices'); return R.ColliderDesc.convexHull(s.vertices);
      case 'trimesh': if (!s.vertices || !s.indices) throw new Error('trimesh collider needs vertices and indices'); return R.ColliderDesc.trimesh(s.vertices, s.indices);
      default: throw new Error(`unknown collider shape "${s.shape}"`);
    }
  }

  /**
   * A cylinder on a body that moves freely: the same height and width, its edges rounded by 0.31 mm. With sharp edges on
   * both, Rapier 0.21 finds no contact between two cylinders that touch exactly, one flat on the other (0 to 1 µm
   * apart), and the upper one falls through: a cup set on a round table, a pile of plates (AB-A-0437). Rounding either one
   * cures it: the loose one is, since loose things stand on each other too. One set into the other by exactly the
   * rounding would still fall through, so that is a depth nobody types.
   * @param {ShapeSpec} s
   */
  looseCylinder(s) {
    const h = (s.height ?? 1) / 2, r = s.radius ?? 0.5, edge = Math.min(LOOSE_EDGE, h / 4, r / 4);
    if (!(edge > 0)) return this.shapeDesc(s); // no size, no edges
    // Rapier weighs only what is inside the rounding: the density makes up for it, so it weighs what a sharp one does
    return this.R.ColliderDesc.roundCylinder(h - edge, r - edge, edge).setDensity((h * r * r) / ((h - edge) * (r - edge) * (r - edge)));
  }

  /**
   * @param {number} body handle of the body it moves with
   * @param {ShapeSpec & { p?: number[], q?: number[], sensor?: boolean, friction?: number, restitution?: number, mass?: number, layer?: string, events?: boolean, ragdoll?: boolean }} spec
   *   p / q: pose relative to the body; ragdoll: a ragdoll's part (Layers.ragdollGroups: it touches the world, never
   *   another ragdoll part). A sensor weighs nothing unless `mass` says so: it is a place, not a thing
   * @returns {number} collider handle
   */
  createCollider(body, spec) {
    const R = this.R;
    const on = this.world.getRigidBody(body), round = spec.shape === 'cylinder' && !spec.sensor && on.isDynamic();
    const d = round ? this.looseCylinder(spec) : this.shapeDesc(spec);
    if (spec.p) d.setTranslation(spec.p[0], spec.p[1], spec.p[2]);
    if (spec.q) d.setRotation(q(spec.q));
    if (spec.friction !== undefined) d.setFriction(spec.friction);
    if (spec.restitution !== undefined) d.setRestitution(spec.restitution);
    if (spec.mass !== undefined) d.setMass(spec.mass);
    d.setCollisionGroups(spec.ragdoll ? this.layers.ragdollGroups(spec.layer) : this.layers.groups(spec.layer));
    if (spec.sensor) {
      d.setSensor(true);
      if (spec.mass === undefined) d.setDensity(0); // Rapier's default of 1 kg/m³ would count towards the body it is on (AB-A-0430)
      // Sensors don't see kinematic bodies unless KINEMATIC_FIXED is on (spike gotcha 2).
      d.setActiveCollisionTypes(R.ActiveCollisionTypes.DEFAULT | R.ActiveCollisionTypes.KINEMATIC_FIXED | R.ActiveCollisionTypes.KINEMATIC_KINEMATIC);
    }
    if (spec.sensor || spec.events) d.setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    return this.world.createCollider(d, on).handle;
  }

  /** Switch collision events on or off for a collider (contact signals cost only when used). */
  setColliderEvents(collider, on) { this.world.getCollider(collider).setActiveEvents(on ? this.R.ActiveEvents.COLLISION_EVENTS : this.R.ActiveEvents.NONE); }

  /** Set a collider's mass after the fact (inertia follows from its shape). */
  setColliderMass(collider, mass) { this.world.getCollider(collider).setMass(mass); }
  /** Shape volume in m³, for sharing a body's mass among its colliders. */
  colliderVolume(collider) {
    const c = this.world.getCollider(collider);
    if (c.shapeType() !== this.R.ShapeType.RoundCylinder) return c.volume();
    const edge = c.roundRadius(), r = c.radius() + edge; // Rapier counts only what is inside the rounding
    return Math.PI * r * r * 2 * (c.halfHeight() + edge);
  }

  /**
   * A revolute (hinge) joint with optional limits and a position motor.
   * @param {number} a body handle
   * @param {number} b body handle
   * @param {{ anchorA?: number[], anchorB?: number[], axis?: number[], limits?: number[], motor?: { target: number, stiffness: number, damping: number }, contacts?: boolean }} spec
   *   contacts: whether the two jointed bodies collide with each other (Rapier's default, true)
   */
  createRevolute(a, b, { anchorA = [0, 0, 0], anchorB = [0, 0, 0], axis = [0, 1, 0], limits, motor, contacts = true }) {
    const jd = this.R.JointData.revolute(v(anchorA), v(anchorB), v(axis));
    const joint = this.world.createImpulseJoint(jd, this.world.getRigidBody(a), this.world.getRigidBody(b), true);
    if (!contacts) joint.setContactsEnabled(false);
    if (limits) joint.setLimits(limits[0], limits[1]);
    if (motor) joint.configureMotorPosition(motor.target, motor.stiffness, motor.damping);
    return joint.handle;
  }
  /**
   * A prismatic (slider) joint along an axis, with optional limits and a position motor.
   * @param {number} a @param {number} b body handles
   * @param {{ anchorA?: number[], anchorB?: number[], axis?: number[], limits?: number[], motor?: { target: number, stiffness: number, damping: number }, contacts?: boolean }} spec
   */
  createPrismatic(a, b, { anchorA = [0, 0, 0], anchorB = [0, 0, 0], axis = [0, 1, 0], limits, motor, contacts = true }) {
    const jd = this.R.JointData.prismatic(v(anchorA), v(anchorB), v(axis));
    const joint = this.world.createImpulseJoint(jd, this.world.getRigidBody(a), this.world.getRigidBody(b), true);
    if (!contacts) joint.setContactsEnabled(false);
    if (limits) joint.setLimits(limits[0], limits[1]);
    if (motor) joint.configureMotorPosition(motor.target, motor.stiffness, motor.damping);
    return joint.handle;
  }

  /** A fixed joint: holds body b where it is relative to a, at the anchors (frames identity). */
  createFixedJoint(a, b, { anchorA = [0, 0, 0], anchorB = [0, 0, 0], contacts = true } = {}) {
    const id = { w: 1, x: 0, y: 0, z: 0 };
    const jd = this.R.JointData.fixed(v(anchorA), id, v(anchorB), id);
    const joint = this.world.createImpulseJoint(jd, this.world.getRigidBody(a), this.world.getRigidBody(b), true);
    if (!contacts) joint.setContactsEnabled(false);
    return joint.handle;
  }

  /**
   * A ball-and-socket joint (M3 W7: shoulders, hips, the neck, the spine of a ragdoll), with optional limits per
   * angular axis and joint friction.
   *
   * The joint's frame on each body is the anchor and a rotation (frameA, frameB, in each body's own frame); the joint is
   * at zero when the two frames coincide, and limits are angles about the frame's x, y and z axes (Rapier bounds the
   * relative rotation's components, so each limit is exact alone and approximate when several axes bend at once).
   * Rapier's JS API sets limits only on one-axis joints; the raw joint set takes them on any axis of any joint.
   * friction: a velocity motor at zero on each angular axis, damping the relative spin. Rapier's default motor model is
   * acceleration-based, so it is a rate (1/s) whatever the parts weigh. It is not a powered joint: motors that seek
   * a pose aren't built yet (Rapier has them, PRD §5.5). Joints are made at one fixed place in the solver's order: their creation order.
   * @param {number} a @param {number} b body handles
   * @param {{ anchorA?: number[], anchorB?: number[], frameA?: number[], frameB?: number[],
   *   limits?: { x?: number[], y?: number[], z?: number[] }, friction?: number, contacts?: boolean }} spec
   */
  createSpherical(a, b, { anchorA = [0, 0, 0], anchorB = [0, 0, 0], frameA = [0, 0, 0, 1], frameB = [0, 0, 0, 1], limits = {}, friction = 0, contacts = true } = {}) {
    const R = this.R;
    const joint = this.world.createImpulseJoint(R.JointData.spherical(v(anchorA), v(anchorB)), this.world.getRigidBody(a), this.world.getRigidBody(b), true);
    joint.setLocalFrame1(v(anchorA), q(frameA));
    joint.setLocalFrame2(v(anchorB), q(frameB));
    if (!contacts) joint.setContactsEnabled(false);
    const axes = { x: R.JointAxis.AngX, y: R.JointAxis.AngY, z: R.JointAxis.AngZ };
    const raw = this.world.impulseJoints.raw; // the typed handle Rapier returns for a ball has no per-axis setters
    for (const [k, axis] of Object.entries(axes)) {
      const l = limits[k];
      if (l) raw.jointSetLimits(joint.handle, axis, l[0], l[1]);
      if (friction > 0) raw.jointConfigureMotorVelocity(joint.handle, axis, 0, friction);
    }
    return joint.handle;
  }

  /**
   * A hinge given by frames (M3 W7: knees, elbows): it turns about frame x, where the frames are as createSpherical's,
   * with limits on that angle and joint friction. createRevolute's axis-and-anchors form stays for doors.
   * @param {number} a @param {number} b body handles
   * @param {{ anchorA?: number[], anchorB?: number[], frameA?: number[], frameB?: number[], limits?: number[], friction?: number, contacts?: boolean }} spec
   */
  createHinge(a, b, { anchorA = [0, 0, 0], anchorB = [0, 0, 0], frameA = [0, 0, 0, 1], frameB = [0, 0, 0, 1], limits, friction = 0, contacts = true } = {}) {
    const jd = this.R.JointData.revolute(v(anchorA), v(anchorB), { x: 1, y: 0, z: 0 });
    const joint = this.world.createImpulseJoint(jd, this.world.getRigidBody(a), this.world.getRigidBody(b), true);
    joint.setLocalFrame1(v(anchorA), q(frameA));
    joint.setLocalFrame2(v(anchorB), q(frameB));
    if (!contacts) joint.setContactsEnabled(false);
    if (limits) joint.setLimits(limits[0], limits[1]);
    if (friction > 0) joint.configureMotorVelocity(0, friction);
    return joint.handle;
  }

  /**
   * Set a joint's angular limits again ({ x, y, z }, radians, about its frame's axes; an axis left out keeps its limits):
   * a ball's three, a hinge's x. [−π, π] opens an axis: Rapier bounds the sine of the half angle, which never passes ±1.
   */
  setAngularLimits(joint, limits) {
    const R = this.R, raw = this.world.impulseJoints.raw;
    for (const [k, axis] of [['x', R.JointAxis.AngX], ['y', R.JointAxis.AngY], ['z', R.JointAxis.AngZ]]) if (limits[k]) raw.jointSetLimits(joint, axis, limits[k][0], limits[k][1]);
  }
  /** Switch a collider (a sensor, say) on or off; off, it neither collides nor senses. Part of the snapshot. */
  setColliderEnabled(collider, on) { this.world.getCollider(collider)?.setEnabled(on); }

  setMotorTarget(joint, target, stiffness, damping) {
    this.world.getImpulseJoint(joint).configureMotorPosition(target, stiffness, damping);
    // A sleeping door wouldn't feel its motor change.
    this.world.getImpulseJoint(joint).body2().wakeUp();
  }

  removeBody(handle) { const b = this.world.getRigidBody(handle); if (b) this.world.removeRigidBody(b); }
  removeCollider(handle) { const c = this.world.getCollider(handle); if (c) this.world.removeCollider(c, true); }
  removeJoint(handle) { const j = this.world.getImpulseJoint(handle); if (j) this.world.removeImpulseJoint(j, true); }

  // ---------------------------------------------------------------- poses and forces

  /**
   * Copy a body's world pose into objects with set(x, y, z) and set(x, y, z, w) (three's Vector3 and
   * Quaternion): no arrays per call, and one set() each. Setting a three Quaternion's components one by
   * one fires its change callback (and Object3D's Euler re-sync) four times.
   */
  readPose(handle, outPosition, outQuaternion) {
    const b = this.world.getRigidBody(handle);
    const t = b.translation(), r = b.rotation();
    outPosition.set(t.x, t.y, t.z);
    outQuaternion.set(r.x, r.y, r.z, r.w);
  }
  /** World pose of a body. */
  bodyPose(handle) { const b = this.world.getRigidBody(handle); return { p: arr3(b.translation()), q: arr4(b.rotation()) }; }
  /** Where a kinematic body should be after the next step. */
  setKinematicPose(handle, p, rot) { const b = this.world.getRigidBody(handle); b.setNextKinematicTranslation(v(p)); b.setNextKinematicRotation(q(rot)); }
  /** Teleport (any body type). */
  setPose(handle, p, rot) { const b = this.world.getRigidBody(handle); b.setTranslation(v(p), true); b.setRotation(q(rot), true); }
  /** Teleport a kinematic body, its colliders with it at once (setPose leaves them behind until the next step). */
  placeBody(handle, p, rot) { this.setPose(handle, p, rot); this.setKinematicPose(handle, p, rot); this.world.propagateModifiedBodyPositionsToColliders(); }
  /** A body's velocities: linear (m/s) and angular (rad/s), world space. */
  bodyMotion(handle) { const b = this.world.getRigidBody(handle); return { lv: arr3(b.linvel()), av: arr3(b.angvel()) }; }
  setMotion(handle, lv, av) { const b = this.world.getRigidBody(handle); b.setLinvel(v(lv), true); b.setAngvel(v(av), true); }
  /** Change a body's damping (a ragdoll lying down settles its limbs). Part of the snapshot. */
  setDamping(handle, linear, angular) { const b = this.world.getRigidBody(handle); b.setLinearDamping(linear); b.setAngularDamping(angular); }
  applyImpulse(handle, impulse) { this.world.getRigidBody(handle).applyImpulse(v(impulse), true); }
  isSleeping(handle) { return this.world.getRigidBody(handle).isSleeping(); }
  /** Call f(handle) for every awake body (Rapier's active set): cheap on a settled scene. */
  forEachAwakeBody(f) { this.world.bodies.forEachActiveRigidBody(this.world.islands, (b) => f(b.handle)); }
  bodyOfCollider(collider) { return this.world.getCollider(collider)?.parent()?.handle; }

  // ---------------------------------------------------------------- stepping

  /**
   * One engine step (1/60 s, split into `substeps` Rapier steps). Returns the collision events that
   * started or stopped, in Rapier's order: [{ a, b, started }] with collider handles.
   */
  step() {
    const out = [];
    for (let i = 0; i < this.substeps; i++) {
      this.world.step(this.events);
      this.events.drainCollisionEvents((a, b, started) => out.push({ a, b, started }));
    }
    return out;
  }

  // ---------------------------------------------------------------- character controllers

  /**
   * A kinematic character controller (Rapier's KinematicCharacterController): slides along walls, climbs
   * slopes up to `maxSlope`, steps up to `stepHeight`, snaps down to the ground, pushes dynamic bodies.
   * Sensors never block it (spike gotcha 1).
   *
   * Two things are ours, not Rapier's:
   *   push   Rapier gives what the character walks into the speed it walks at, however heavy it is: a parked van of
   *          900 kg went along at walking pace. Here a body heavier than the character's own `mass` gets at most `push`
   *          newtons (AB-A-0434). Lighter ones, a crate or the leaf of a swing door, go along as Rapier has it.
   *   steps  Rapier sometimes takes a thin wall it already touches for a step and lifts the character beside it, where
   *          nothing holds it up. A lift that ends on nothing is worked out again without steps (AB-A-0423).
   * @param {{ offset?: number, groundMargin?: number, maxSlope?: number, minSlide?: number, stepHeight?: number, stepWidth?: number, snap?: number, mass?: number, push?: number, layers?: string[] }} [opts] angles in radians
   * @returns {{ move: (collider: number, desired: number[]) => { movement: number[], grounded: boolean }, above: number, free: () => void, rebuild: () => void }}
   *   above: how far over the ground it keeps the collider's bottom (m)
   */
  createCharacterController({ offset = 0.02, groundMargin = 0.005, maxSlope = 0.7853981633974483, minSlide = 0.5235987755982988, stepHeight = 0.35, stepWidth = 0.2, snap = 0.3, mass = 70, push = 400, layers } = {}) {
    const R = this.R;
    // Rapier's controllers live outside the world and aren't in its snapshots: build one now and again
    // whenever restore() replaces the world.
    const build = () => {
      const k = this.world.createCharacterController(offset);
      k.setMaxSlopeClimbAngle(maxSlope);
      k.setMinSlopeSlideAngle(minSlide);
      k.enableAutostep(stepHeight, stepWidth, true);
      k.enableSnapToGround(snap);
      k.setApplyImpulsesToDynamicBodies(false); // move() switches it on for the bodies it touches
      k.setCharacterMass(mass);
      return k;
    };
    let kcc = build();
    const groups = this.layers.queryGroups(layers);
    const ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    const handle = {
      above: offset + groundMargin,
      rebuild: () => { kcc = build(); },
      move: (collider, desired) => {
        const c = this.world.getCollider(collider), compute = () => kcc.computeColliderMovement(c, v(desired), R.QueryFilterFlags.EXCLUDE_SENSORS, groups);
        compute();
        const up = kcc.computedMovement().y;
        const lifted = desired[1] <= 0 && up > 2 * offset && !this.holdsUp(c, kcc.computedMovement(), 2 * offset + groundMargin, groups);
        if (lifted) { kcc.disableAutostep(); compute(); }
        this.pushTouched(kcc, compute, mass, push);
        if (lifted) kcc.enableAutostep(stepHeight, stepWidth, true);
        const m = arr3(kcc.computedMovement());
        let grounded = kcc.computedGrounded();
        // Rapier 0.21's controller lets a capsule sink into box, convex and round-box colliders (not
        // trimeshes) a little each step until it sticks, in all three builds (AB-L recorded). Keep the
        // capsule's bottom `offset` above the ground under it with one downward ray from its centre.
        const shape = c.shape;
        if (desired[1] <= 0 && shape.halfHeight !== undefined && shape.radius !== undefined) {
          const t = c.translation();
          // Rapier stores shapes in f32, but a collider created in this session caches its JS shape with the
          // description's f64 numbers, while one from restoreSnapshot reads the f32 ones: round to f32 so a
          // restored run computes exactly what the original did.
          const reach = Math.fround(shape.halfHeight) + Math.fround(shape.radius);
          ray.origin = { x: t.x + m[0], y: t.y + m[1], z: t.z + m[2] };
          const hit = this.world.castRay(ray, reach + 0.05, true, R.QueryFilterFlags.EXCLUDE_SENSORS, groups, c, c.parent());
          if (hit) {
            const ground = ray.origin.y - hit.timeOfImpact, bottom = ray.origin.y - reach;
            // Held `groundMargin` above the controller's own offset: at exactly the offset the floor
            // intermittently reads as an obstacle and the step stalls (22 stalls in 600 steps at 0, none at 5 mm).
            const rest = ground + offset + groundMargin;
            if (bottom < rest) { m[1] += rest - bottom; grounded = true; }
          }
        }
        return { movement: m, grounded };
      },
      free: () => { this.world.removeCharacterController(kcc); this.controllers.delete(handle); },
    };
    this.controllers.add(handle);
    return handle;
  }

  /** Is there anything within `reach` under a collider once it has moved by `by`? */
  holdsUp(c, by, reach, groups) {
    const t = c.translation();
    return !!this.world.castShape({ x: t.x + by.x, y: t.y + by.y, z: t.z + by.z }, c.rotation(), { x: 0, y: -1, z: 0 }, c.shape, 0, reach, true, this.R.QueryFilterFlags.EXCLUDE_SENSORS, groups, c, c.parent());
  }

  /**
   * Push the dynamic bodies a character controller has just walked into. Rapier works out what it takes to bring them to
   * the character's speed; one heavier than the character (`mass`) gets at most `push` newtons of it.
   */
  pushTouched(kcc, compute, mass, push) {
    /** @type {Map<number, { body: any, v: any, w: any }>} */ const heavy = new Map();
    let any = false;
    for (let i = 0, n = kcc.numComputedCollisions(); i < n; i++) {
      const body = kcc.computedCollision(i)?.collider?.parent();
      if (!body?.isDynamic()) continue;
      any = true;
      if (body.mass() > mass && !heavy.has(body.handle)) heavy.set(body.handle, { body, v: body.linvel(), w: body.angvel() });
    }
    if (!any) return;
    kcc.setApplyImpulsesToDynamicBodies(true); compute(); kcc.setApplyImpulsesToDynamicBodies(false);
    const most = push * DT;
    for (const { body, v: v0, w: w0 } of heavy.values()) {
      const v1 = body.linvel(), dx = v1.x - v0.x, dy = v1.y - v0.y, dz = v1.z - v0.z, impulse = body.mass() * Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(impulse > most)) continue;
      const k = most / impulse, w1 = body.angvel();
      body.setLinvel({ x: v0.x + k * dx, y: v0.y + k * dy, z: v0.z + k * dz }, true);
      body.setAngvel({ x: w0.x + k * (w1.x - w0.x), y: w0.y + k * (w1.y - w0.y), z: w0.z + k * (w1.z - w0.z) }, true);
    }
  }

  // ---------------------------------------------------------------- vehicles (M3 W8)

  /**
   * A raycast vehicle on a dynamic chassis body (Rapier's DynamicRayCastVehicleController): each wheel a ray down from
   * its hard point with a spring, friction and the steering, engine force and brake set every step. The chassis frame
   * is VRMXI's (+Y up, the front +Z). Like the character controller it lives outside Rapier's world and its snapshot:
   * it is built again whenever restore() replaces the world, and the wheels' inputs are set again every step, so nothing
   * it keeps between steps (wheel spin, for drawing) changes the simulation.
   * @param {number} chassis body handle
   * @param {{ wheels: Array<{ at: number[], radius: number, rest?: number, travel?: number, stiffness?: number,
   *   compression?: number, relaxation?: number, maxForce?: number, friction?: number, side?: number }>, layers?: string[] }} spec
   *   at: the wheel's centre at rest, in the chassis frame; rest: suspension rest length (the hard point is that far
   *   above the centre); travel: how far it compresses; friction: slip friction; side: sideways grip
   * @returns {{ update: (dt: number, inputs: Array<{ steer?: number, engine?: number, brake?: number }>) => void,
   *   wheels: () => Array<{ steer: number, spin: number, suspension: number, contact: boolean }>, speed: () => number,
   *   rebuild: () => void, free: () => void }}
   */
  createVehicle(chassis, { wheels, layers } = { wheels: [] }) {
    const R = this.R;
    const groups = this.layers.queryGroups(layers);
    const build = () => {
      const c = this.world.createVehicleController(this.world.getRigidBody(chassis));
      c.indexUpAxis = 1;
      c.setIndexForwardAxis = 2; // Rapier names this setter as a property
      wheels.forEach((w, i) => {
        const rest = w.rest ?? 0.2;
        c.addWheel(v([w.at[0], w.at[1] + rest, w.at[2]]), { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, rest, w.radius);
        c.setWheelMaxSuspensionTravel(i, w.travel ?? 0.15);
        c.setWheelSuspensionStiffness(i, w.stiffness ?? 30);
        c.setWheelSuspensionCompression(i, w.compression ?? 2.4);
        c.setWheelSuspensionRelaxation(i, w.relaxation ?? 3.2);
        c.setWheelMaxSuspensionForce(i, w.maxForce ?? Infinity); // the springs go by the chassis' mass and the travel is bounded: a cap of 6000 N let 5 t sink to the ground
        c.setWheelFrictionSlip(i, w.friction ?? 2.5);
        c.setWheelSideFrictionStiffness(i, w.side ?? 1);
      });
      return c;
    };
    let ctl = build();
    const handle = {
      rebuild: () => { ctl = build(); },
      update: (dt, inputs) => {
        inputs.forEach((x, i) => { ctl.setWheelSteering(i, x.steer ?? 0); ctl.setWheelEngineForce(i, x.engine ?? 0); ctl.setWheelBrake(i, x.brake ?? 0); });
        // A parked car sleeps. Driving wakes it; otherwise the controller leaves a sleeping chassis alone: Rapier's would
        // keep adding its springs' impulse to a body that no longer integrates (measured: 0.72 m/s upward, never
        // applied, read back as speed, and a kick on waking). Anything that hits the car wakes it.
        const body = this.world.getRigidBody(chassis);
        if (inputs.some((x) => x.engine || x.steer)) body.wakeUp();
        else if (body.isSleeping()) return;
        ctl.updateVehicle(dt, R.QueryFilterFlags.EXCLUDE_SENSORS, groups);
      },
      wheels: () => wheels.map((_, i) => ({ steer: ctl.wheelSteering(i) ?? 0, spin: ctl.wheelRotation(i) ?? 0, suspension: ctl.wheelSuspensionLength(i) ?? 0, contact: ctl.wheelIsInContact(i) })),
      // from the chassis itself (its velocity along its front, +z), not the controller's figure: that is computed by its
      // last update, so a controller built again after a restore would read 0 until it has run once
      speed: () => {
        const b = this.world.getRigidBody(chassis);
        if (b.isSleeping()) return 0;
        const r = b.rotation(), l = b.linvel();
        const fx = 2 * (r.x * r.z + r.w * r.y), fy = 2 * (r.y * r.z - r.w * r.x), fz = 1 - 2 * (r.x * r.x + r.y * r.y);
        return l.x * fx + l.y * fy + l.z * fz;
      },
      free: () => { this.world.removeVehicleController(ctl); this.controllers.delete(handle); },
    };
    this.controllers.add(handle);
    return handle;
  }

  // ---------------------------------------------------------------- queries

  /**
   * First hit along a ray.
   * @param {number[]} origin @param {number[]} dir unit direction @param {number} maxDistance
   * @param {{ layers?: string[], excludeSensors?: boolean, excludeBody?: number }} [opts]
   * @returns {{ collider: number, distance: number, point: number[], normal: number[] } | null}
   */
  raycast(origin, dir, maxDistance, { layers, excludeSensors = true, excludeBody } = {}) {
    const R = this.R;
    const ray = new R.Ray(v(origin), v(dir));
    const flags = excludeSensors ? R.QueryFilterFlags.EXCLUDE_SENSORS : 0;
    const exclude = excludeBody !== undefined ? this.world.getRigidBody(excludeBody) : undefined;
    const hit = this.world.castRayAndGetNormal(ray, maxDistance, true, flags, this.layers.queryGroups(layers), undefined, exclude);
    this.onRay?.(origin, dir, maxDistance, hit ? hit.timeOfImpact : null);
    if (!hit) return null;
    const t = hit.timeOfImpact;
    return { collider: hit.collider.handle, distance: t, point: [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t], normal: arr3(hit.normal) };
  }

  /**
   * Sweep a shape along a velocity; first hit within maxToi (in units of the velocity vector).
   * @param {ShapeSpec} shape @param {number[]} p @param {number[]} rot @param {number[]} velocity @param {number} maxToi
   * @param {{ layers?: string[], excludeSensors?: boolean }} [opts]
   */
  shapecast(shape, p, rot, velocity, maxToi, { layers, excludeSensors = true } = {}) {
    const R = this.R;
    const s = this.shapeDesc(shape).shape;
    const flags = excludeSensors ? R.QueryFilterFlags.EXCLUDE_SENSORS : 0;
    const hit = this.world.castShape(v(p), q(rot), v(velocity), s, 0, maxToi, true, flags, this.layers.queryGroups(layers));
    if (!hit) return null;
    return { collider: hit.collider.handle, toi: hit.time_of_impact ?? hit.timeOfImpact, normal: arr3(hit.normal1 ?? hit.normal2 ?? { x: 0, y: 0, z: 0 }) };
  }

  /** Colliders currently overlapping a sensor (or touching a solid collider). */
  overlapping(collider) {
    const c = this.world.getCollider(collider), out = [];
    if (c.isSensor()) this.world.intersectionPairsWith(c, (o) => out.push(o.handle));
    else this.world.contactPairsWith(c, (o) => out.push(o.handle));
    return out;
  }

  // ---------------------------------------------------------------- snapshot and debug

  /** The whole world as bytes (bodies, colliders, joints, contacts, sleep state). Handles survive. */
  snapshot() { return this.world.takeSnapshot(); }
  /** Replace the world with a snapshot (from this build of Rapier only). */
  restore(bytes) {
    const ts = this.world.timestep;
    this.world.free();
    this.world = this.R.World.restoreSnapshot(bytes);
    this.world.timestep = ts;
    for (const c of this.controllers) c.rebuild();
  }

  /** Line segments of every collider, for debug draw: { vertices: Float32Array (xyz pairs), colors: Float32Array (rgba) }. */
  debugLines() { const d = this.world.debugRender(); return { vertices: d.vertices, colors: d.colors }; }

  free() { this.world.free(); this.events.free(); }
}

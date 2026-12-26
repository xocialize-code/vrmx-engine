// A small Jolt world for the pilot: just enough of the shapes, bodies and characters of @vrmxg/physics to put the same
// questions to both engines. Not an adapter. Sizes as the engine's: boxes by full extents, capsules by total height.
export const DT = 1 / 60;
export const FIXED = 0, MOVING = 1, CHARACTER = 2, LAYERS = 3;

export class JoltWorld {
  constructor(J, { gravity = [0, -9.81, 0], innerHitsMoving = true } = {}) {
    this.J = J; this.trash = [];
    const pairs = new J.ObjectLayerPairFilterTable(LAYERS);
    pairs.EnableCollision(FIXED, MOVING); pairs.EnableCollision(MOVING, MOVING); pairs.EnableCollision(FIXED, CHARACTER);
    pairs.EnableCollision(MOVING, CHARACTER);
    const still = new J.BroadPhaseLayer(0), moving = new J.BroadPhaseLayer(1), bp = new J.BroadPhaseLayerInterfaceTable(LAYERS, 2);
    bp.MapObjectToBroadPhaseLayer(FIXED, still); bp.MapObjectToBroadPhaseLayer(MOVING, moving); bp.MapObjectToBroadPhaseLayer(CHARACTER, moving);
    const s = new J.JoltSettings();
    s.mObjectLayerPairFilter = pairs; s.mBroadPhaseLayerInterface = bp;
    s.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, pairs, LAYERS);
    this.jolt = new J.JoltInterface(s); J.destroy(s);
    this.system = this.jolt.GetPhysicsSystem(); this.bi = this.system.GetBodyInterface();
    this.gravity = new J.Vec3(...gravity); this.system.SetGravity(this.gravity);
    this.characters = [];
  }
  v(a) { return new this.J.Vec3(a[0], a[1], a[2]); }
  rv(a) { return new this.J.RVec3(a[0], a[1], a[2]); }
  q(a) { return new this.J.Quat(a[0], a[1], a[2], a[3]); }
  shape(s) {
    const J = this.J, made = (x) => { const r = x.Create(); if (r.HasError()) throw new Error(r.GetError().c_str()); return r.Get(); };
    let out;
    switch (s.shape) {
      // Jolt rounds edges by a convex radius of up to 5 cm; thin things need less
      case 'box': { const h = s.size.map((x) => x / 2); out = new J.BoxShapeSettings(this.v(h), Math.min(0.05, ...h.map((x) => x / 2)), null); break; }
      case 'sphere': out = new J.SphereShapeSettings(s.radius, null); break;
      case 'capsule': out = new J.CapsuleShapeSettings(Math.max(1e-4, s.height / 2 - s.radius), s.radius, null); break;
      case 'cylinder': out = new J.CylinderShapeSettings(s.height / 2, s.radius, Math.min(0.05, s.height / 4, s.radius / 2), null); break;
      case 'trimesh': {
        const t = new J.TriangleList(), at = (i) => new J.Vec3(s.vertices[i * 3], s.vertices[i * 3 + 1], s.vertices[i * 3 + 2]);
        for (let i = 0; i < s.indices.length; i += 3) t.push_back(new J.Triangle(at(s.indices[i]), at(s.indices[i + 1]), at(s.indices[i + 2])));
        out = new J.MeshShapeSettings(t, new J.PhysicsMaterialList()); break;
      }
      case 'convex': {
        const c = new J.ConvexHullShapeSettings(); for (let i = 0; i < s.vertices.length; i += 3) c.mPoints.push_back(at3(J, s.vertices, i));
        out = c; break;
      }
      default: throw new Error(`no ${s.shape}`);
    }
    if (s.p || s.q) out = (new J.RotatedTranslatedShapeSettings(this.v(s.p ?? [0, 0, 0]), this.q(s.q ?? [0, 0, 0, 1]), out));
    return made(out);
  }
  body(type, shape, { p = [0, 0, 0], q = [0, 0, 0, 1], mass, friction = 0.5, sensor = false, linearDamping = 0, angularDamping = 0, layer } = {}) {
    const J = this.J, motion = { fixed: J.EMotionType_Static, kinematic: J.EMotionType_Kinematic, dynamic: J.EMotionType_Dynamic }[type];
    const c = new J.BodyCreationSettings(shape.shape ? this.shape(shape) : shape, this.rv(p), this.q(q), motion, layer ?? (type === 'fixed' ? FIXED : MOVING));
    c.mFriction = friction; c.mIsSensor = sensor; c.mLinearDamping = linearDamping; c.mAngularDamping = angularDamping;
    if (mass !== undefined) { c.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; c.mMassPropertiesOverride.mMass = mass; }
    const b = this.bi.CreateBody(c); J.destroy(c);
    this.bi.AddBody(b.GetID(), type === 'fixed' ? J.EActivation_DontActivate : J.EActivation_Activate);
    return b;
  }
  /** Someone who walks: Jolt's CharacterVirtual, a capsule 60 cm wide and 1.6 m tall. `at` is its middle, as the engine's walker. */
  character(at, { radius = 0.3, height = 1.6, mass = 70, strength = 100, maxSlope = Math.PI / 4, stepHeight = 0.35, snap = 0.3, inner = true, padding = 0.02 } = {}) {
    const J = this.J, s = new J.CharacterVirtualSettings();
    s.mShape = this.shape({ shape: 'capsule', radius, height });
    if (inner) { s.mInnerBodyShape = this.shape({ shape: 'capsule', radius, height }); s.mInnerBodyLayer = CHARACTER; }
    s.mMass = mass; s.mMaxStrength = strength; s.mMaxSlopeAngle = maxSlope; s.mCharacterPadding = padding;
    s.mSupportingVolume = new J.Plane(new J.Vec3(0, 1, 0), height / 2 - radius); // only what is under the lower cap carries
    const c = new J.CharacterVirtual(s, this.rv(at), this.q([0, 0, 0, 1]), this.system);
    const u = new J.ExtendedUpdateSettings();
    u.mWalkStairsStepUp = this.v([0, stepHeight, 0]); u.mStickToFloorStepDown = this.v([0, -snap, 0]);
    const f = { bp: new J.DefaultBroadPhaseLayerFilter(this.jolt.GetObjectVsBroadPhaseLayerFilter(), CHARACTER), ob: new J.DefaultObjectLayerFilter(this.jolt.GetObjectLayerPairFilter(), CHARACTER), body: new J.BodyFilter(), shape: new J.ShapeFilter() };
    const vel = new J.Vec3(0, 0, 0), ch = {
      c, reach: height / 2,
      /** One step at a wanted sideways speed (m/s): on the ground she takes its speed, in the air she falls. */
      move: (vx, vz, jump = 0) => {
        const on = c.GetGroundState() === J.EGroundState_OnGround, vy = c.GetLinearVelocity().GetY();
        if (on) { c.UpdateGroundVelocity(); const g = c.GetGroundVelocity(); const gx = g.GetX(), gy = g.GetY(), gz = g.GetZ(); vel.Set(vx + gx, vy - gy < 0.1 ? gy + jump : vy, vz + gz); }
        else vel.Set(vx, vy, vz);
        vel.SetY(vel.GetY() - 9.81 * DT); c.SetLinearVelocity(vel);
        c.ExtendedUpdate(DT, this.gravity, u, f.bp, f.ob, f.body, f.shape, this.jolt.GetTempAllocator());
      },
      get at() { const p = c.GetPosition(); return [p.GetX(), p.GetY(), p.GetZ()]; },
      get feet() { return c.GetPosition().GetY() - height / 2; },
      get grounded() { return c.GetGroundState() === J.EGroundState_OnGround; },
    };
    this.characters.push(ch); return ch;
  }
  step() { this.jolt.Step(DT, 1); }
  pose(b) { const p = b.GetPosition(), x = p.GetX(), y = p.GetY(), z = p.GetZ(), r = b.GetRotation(); return [x, y, z, r.GetX(), r.GetY(), r.GetZ(), r.GetW()]; }

  /** The moving state as bytes that JavaScript owns (a save file needs that). Shapes, bodies and joints are not in it. */
  save() {
    const J = this.J, r = new J.StateRecorderJS(); let buf = new Uint8Array(1 << 16), n = 0;
    r.WriteBytes = (ptr, size) => { if (n + size > buf.length) { const b = new Uint8Array(Math.max(buf.length * 2, n + size)); b.set(buf); buf = b; } buf.set(J.HEAPU8.subarray(ptr, ptr + size), n); n += size; };
    r.ReadBytes = () => {}; r.IsEOF = () => false; r.IsFailed = () => false;
    this.system.SaveState(r); for (const ch of this.characters) ch.c.SaveState(r);
    J.destroy(r); return buf.slice(0, n);
  }
  load(bytes) {
    const J = this.J, r = new J.StateRecorderJS(); let at = 0, bad = false;
    r.ReadBytes = (ptr, size) => { if (at + size > bytes.length) { bad = true; return; } J.HEAPU8.set(bytes.subarray(at, at + size), ptr); at += size; };
    r.WriteBytes = () => {}; r.IsEOF = () => at >= bytes.length; r.IsFailed = () => bad;
    const ok = this.system.RestoreState(r); for (const ch of this.characters) ch.c.RestoreState(r);
    J.destroy(r); return ok && !bad && at === bytes.length;
  }
  free() { for (const ch of this.characters) this.J.destroy(ch.c); this.J.destroy(this.jolt); }
}
const at3 = (J, a, i) => new J.Vec3(a[i], a[i + 1], a[i + 2]);

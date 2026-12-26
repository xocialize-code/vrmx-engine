// Test assets. The VRMs and vrmxa-core live beside this repository on the development Mac (and in CI only
// when the specification and the avatar studio are checked out next to it), so the character tests skip,
// and say so, when they're missing. Every clip here is generated (CC0): walk, run, jump, fall, land and an
// "idle with a sword" for an item's set, as .vrma written by vrmxa-core's own writer.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEV = new URL('../../../../../', import.meta.url);
export const PATHS = {
  spec: fileURLToPath(new URL('vrmx-specification/assets/spec/spec.vrm', DEV)),
  core: fileURLToPath(new URL('vrmx-core/src/index.js', DEV)),
  coreAnim: fileURLToPath(new URL('vrmx-core/src/anim/index.js', DEV)),
  full: fileURLToPath(new URL('vrmx-core/fixtures/characters/full.vrmxa', DEV)),
  hair: fileURLToPath(new URL('vrmx-specification/fixtures/items/hair.vrmxw', DEV)),
  vroid10: fileURLToPath(new URL('../../../../spike-determinism/web/public/models/vroid10.vrm', import.meta.url)),
};
export const available = (...keys) => keys.every((k) => fs.existsSync(PATHS[k]));
export const read = (k) => new Uint8Array(fs.readFileSync(PATHS[k]));

export async function vrmxaCore() {
  const part = (name) => import(fileURLToPath(new URL(`vrmx-core/src/${name}/index.js`, DEV)));
  return { ...(await import(PATHS.core)), ...(await import(PATHS.coreAnim)), states: await part('states'), layers: await part('layers'), edit: await part('edit') };
}

const REST = {
  hips: [0, 0.95, 0], spine: [0, 0.1, 0], chest: [0, 0.12, 0], neck: [0, 0.25, 0], head: [0, 0.1, 0],
  leftUpperLeg: [0.08, -0.06, 0], leftLowerLeg: [0, -0.42, 0], leftFoot: [0, -0.42, 0],
  rightUpperLeg: [-0.08, -0.06, 0], rightLowerLeg: [0, -0.42, 0], rightFoot: [0, -0.42, 0],
  leftUpperArm: [0.15, 0.2, 0], rightUpperArm: [-0.15, 0.2, 0],
};
const qx = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const qz = (a) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
const qy = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
/** a then b, as quaternions [x, y, z, w] (b applied first, in a's frame) */
const mulq = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];

/** Spec, `s` times as large: her file with a scale on its root nodes. */
export function sized(s) {
  if (s === 1) return read('spec');
  const b = Buffer.from(read('spec')), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n).toString());
  for (const i of g.scenes[g.scene ?? 0].nodes) g.nodes[i].scale = (g.nodes[i].scale ?? [1, 1, 1]).map((v) => v * s);
  let j = Buffer.from(JSON.stringify(g)); j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
  const out = Buffer.concat([b.subarray(0, 12), Buffer.alloc(8), j, b.subarray(20 + n)]);
  out.writeUInt32LE(out.length, 8); out.writeUInt32LE(j.length, 12); out.write('JSON', 16);
  return new Uint8Array(out);
}

// One generated clip: legs and arms swing by `swing` radians per cycle; `bob` lifts the hips; `travel`
// moves the hips forward by that many metres over the clip (root motion).
// `sit` (0 standing … 1 seated, hips 0.5 m up, thighs level, shins down) may change over the clip (sitTo), and `back`
// has the hips that many metres behind the character's origin when seated, as in clips where the feet stay put; `reach`
// raises the right arm forward (use, take); `gesture` waves both forearms a little (talk). Emotes (M2 W11): `nod` tips
// the neck and head forward that many radians, twice; `cheer` raises both arms high and shakes them. Gestures (M3 W12):
// `shrug` lifts both arms a little and tilts the head; `point` holds the right arm out forward; `laugh` tips the head
// back and shakes the spine; `kneel` (0 standing … 1 kneeling, hips 0.3 m up, thighs up, shins back, leaning forward) may
// change over the clip (kneelTo): getting up from a fall. Idle gestures (AB-A-0315): `look` sweeps the head left and right;
// `tilt` tips the head to one side. Carrying (M5 W7): `carry` holds both forearms out in front at the waist, elbows
// bent, as if under a tray (the only clip with lower-arm tracks, so the other clips' bytes don't change). `rest`: the
// skeleton it is written on ({ bone: [x, y, z] from its parent }); `hands`: how the left and the right hand are turned.
export function makeClip(core, name, { seconds, fps = 30, swing = 0, bob = 0, travel = 0, crouch = 0, armsUp = 0, sit = 0, sitTo = sit, back = 0, rest = null, hands = null, reach = 0, gesture = 0, nod = 0, cheer = 0, shrug = 0, point = 0, laugh = 0, kneel = 0, kneelTo = kneel, look = 0, tilt = 0, carry = 0 }) {
  const frames = Math.round(seconds * fps) + 1;
  const bones = {};
  const names = ['leftUpperLeg', 'rightUpperLeg', 'leftUpperArm', 'rightUpperArm', 'spine'];
  if (sit || sitTo || kneel || kneelTo) names.push('leftLowerLeg', 'rightLowerLeg');
  if (nod || shrug || laugh || look || tilt) names.push('neck', 'head');
  if (carry) names.push('leftLowerArm', 'rightLowerArm');
  if (hands) names.push('leftHand', 'rightHand');
  for (const b of names) bones[b] = new Float32Array(frames * 4);
  const hips = new Float32Array(frames * 3);
  for (let f = 0; f < frames; f++) {
    const t = f / (frames - 1), ph = 2 * Math.PI * t;
    const s = Math.sin(ph) * swing, g = Math.sin(2 * ph) * gesture, k = sit + (sitTo - sit) * t, r = reach * Math.sin(Math.PI * t);
    // the gestures (M3 W12) are 0 for every older clip, so those clips' bytes don't change
    const kn = kneel + (kneelTo - kneel) * t, env = Math.sin(Math.PI * t), sh = shrug * env, la = laugh * env, po = point * Math.min(1, env * 2.5);
    bones.leftUpperLeg.set(qx(s - crouch - k * Math.PI / 2 - kn * 1.6), f * 4);
    bones.rightUpperLeg.set(qx(-s - crouch - k * Math.PI / 2 - kn * 1.6), f * 4);
    if (bones.leftLowerLeg) { bones.leftLowerLeg.set(qx(k * Math.PI / 2 + kn * 2.2), f * 4); bones.rightLowerLeg.set(qx(k * Math.PI / 2 + kn * 2.2), f * 4); }
    const up = cheer * Math.sin(Math.PI * t); // up and down again over the clip
    bones.leftUpperArm.set(qz(-1.2 + armsUp + up - s * 0.5 + g + sh * 0.35), f * 4);
    bones.rightUpperArm.set(r ? qx(-r) : po ? mulq(qy(1.45 * po), qz(1.2 * (1 - po))) : qz(1.2 - armsUp - up + s * 0.5 - g - sh * 0.35), f * 4);
    if (nod) { const a = nod * Math.max(0, Math.sin(2 * ph)); bones.neck.set(qx(a * 0.4), f * 4); bones.head.set(qx(a * 0.6), f * 4); }
    else if (shrug || laugh) { bones.neck.set(qx(-la * 0.2), f * 4); bones.head.set(mulq(qz(sh * 0.22), qx(-la * 0.3 + la * 0.06 * Math.sin(8 * ph))), f * 4); }
    else if (look || tilt) { bones.neck.set(qy(look * 0.35 * Math.sin(ph) * env), f * 4); bones.head.set(mulq(qy(look * 0.45 * Math.sin(ph) * env), qz(tilt * env)), f * 4); }
    bones.spine.set(qx(crouch * 0.3 + kn * 0.6 + la * 0.05 * Math.sin(10 * ph)), f * 4);
    if (carry) { // upper arms nearly down, forearms forward and level, a little give at the elbows over the cycle
      const give = 0.04 * Math.sin(ph);
      bones.leftUpperArm.set(mulq(qx(-0.25 * carry), qz(-1.35 * carry)), f * 4); bones.rightUpperArm.set(mulq(qx(-0.25 * carry), qz(1.35 * carry)), f * 4);
      bones.leftLowerArm.set(qy(-(1.5 + give) * carry), f * 4); bones.rightLowerArm.set(qy((1.5 + give) * carry), f * 4);
      bones.spine.set(qx(-0.06 * carry), f * 4);
    }
    if (hands) { bones.leftHand.set(hands[0], f * 4); bones.rightHand.set(hands[1], f * 4); }
    hips.set([0, 0.95 + bob * Math.abs(Math.sin(ph)) - crouch * 0.2 - k * 0.45 - kn * 0.65, back ? travel * t - back * k : travel * t], f * 3);
  }
  return core.writeVrma({ name, fps, frames, rest: rest ?? (carry ? { ...REST, leftLowerArm: [0.25, 0, 0], rightLowerArm: [-0.25, 0, 0] } : REST), restHips: (rest ?? REST).hips, bones, hips, expressions: {}, custom: new Set(), lookAt: null, lookAtOffset: null, extras: { source: 'engine/packages/character/test/fixtures.mjs' } });
}

/**
 * The test animation document and its clips: a default set (idle, walk at 1.4 m/s, run at 4 m/s, jump,
 * fall, land) and a "sword" set (priority 1, requires the tag "sword") that changes idle.
 * `travel: true` makes walk and run root-motion "travel" clips.
 */
export async function testAnimations(core, { travel = false, actions = false, layers = false, emotes = false, carry = false } = {}) {
  const defs = [
    ['idle', { seconds: 2, swing: 0.03 }, { loops: true, rootMotion: 'inPlace' }],
    // idle variants (AB-A-0315): weighted beside idle in the default set, so standing still isn't one loop
    ['idle-shift', { seconds: 3, swing: 0.07, bob: 0.008 }, { loops: true, rootMotion: 'inPlace' }],
    ['idle-breathe', { seconds: 4, swing: 0.015, bob: 0.018, armsUp: 0.18 }, { loops: true, rootMotion: 'inPlace' }],
    ['walk', { seconds: 1, swing: 0.5, bob: 0.03, travel: travel ? 1.4 : 0 }, { loops: true, speed: 1.4, rootMotion: travel ? 'travel' : 'inPlace' }],
    ['run', { seconds: 0.7, swing: 0.9, bob: 0.06, travel: travel ? 2.8 : 0 }, { loops: true, speed: 4, rootMotion: travel ? 'travel' : 'inPlace' }],
    ['jump', { seconds: 0.4, crouch: 0.4, armsUp: 0.6 }, { loops: false, rootMotion: 'inPlace' }],
    ['fall', { seconds: 0.6, armsUp: 0.9 }, { loops: true, rootMotion: 'inPlace' }],
    ['land', { seconds: 0.3, crouch: 0.5 }, { loops: false, rootMotion: 'inPlace' }],
    ['idle-sword', { seconds: 2, swing: 0.02, armsUp: 0.3 }, { loops: true, rootMotion: 'inPlace' }],
  ];
  // the slots a character plays with items (VRMXI §8): use, equip (for take, until VRMXA has `take`), talk, sit, sitIdle, stand
  const ACTION_DEFS = [
    ['use', { seconds: 0.8, reach: 1.2 }, { loops: false, rootMotion: 'inPlace' }],
    ['equip', { seconds: 1.0, crouch: 0.4, reach: 1.0 }, { loops: false, rootMotion: 'inPlace' }],
    ['talk', { seconds: 2, swing: 0.02, gesture: 0.15 }, { loops: true, rootMotion: 'inPlace' }],
    ['sit', { seconds: 0.8, sit: 0, sitTo: 1 }, { loops: false, rootMotion: 'inPlace' }],
    ['sitIdle', { seconds: 2, sit: 1, swing: 0.01 }, { loops: true, rootMotion: 'inPlace' }],
    ['stand', { seconds: 0.6, sit: 1, sitTo: 0 }, { loops: false, rootMotion: 'inPlace' }],
    // M3 W12: getting up from a fall (a ragdoll's get-up blends into it): from kneeling to standing
    ['getUp', { seconds: 1.2, kneel: 1, kneelTo: 0 }, { loops: false, rootMotion: 'inPlace' }],
  ];
  if (actions) defs.push(...ACTION_DEFS);
  // G10 layers (M2 W8): a wave for the masked `greet` gesture (the right arm raised high, waving)
  if (layers) defs.push(['greet', { seconds: 1.2, reach: 2.6, gesture: 0.35 }, { loops: false, rootMotion: 'inPlace' }]);
  // M5 W7: a carried tray's pose (looped), for the upperBody layer
  if (carry) defs.push(['carry', { seconds: 2, carry: 1 }, { loops: true, rootMotion: 'inPlace' }]);
  // emotes (M2 W11), masked one-shots: a nod (the head), a cheer (both arms), a sip from a cup (the right arm to the mouth)
  const EMOTES = [
    ['nod', { seconds: 1.0, nod: 0.35 }, { loops: false, rootMotion: 'inPlace' }, 'face'],
    ['cheer', { seconds: 1.4, cheer: 1.9, gesture: 0.25 }, { loops: false, rootMotion: 'inPlace' }, 'arms'],
    ['sip', { seconds: 2.0, reach: 2.2 }, { loops: false, rootMotion: 'inPlace' }, 'arms'],
    // M3 W12: a conversation's gestures (a director picks them from the slots the set fills)
    ['shrug', { seconds: 1.1, shrug: 1 }, { loops: false, rootMotion: 'inPlace' }, 'upperBody'],
    ['point', { seconds: 1.6, point: 1 }, { loops: false, rootMotion: 'inPlace' }, 'arms'],
    ['laugh', { seconds: 1.5, laugh: 1 }, { loops: false, rootMotion: 'inPlace' }, 'upperBody'],
    // the companion's idle gestures (AB-A-0315), x- named: not in VRMXA's slot list
    ['x-lookAround', { seconds: 3.0, look: 1 }, { loops: false, rootMotion: 'inPlace' }, 'face'],
    ['x-stretch', { seconds: 2.4, cheer: 2.5 }, { loops: false, rootMotion: 'inPlace' }, 'arms'],
    ['x-headTilt', { seconds: 1.6, tilt: 0.28 }, { loops: false, rootMotion: 'inPlace' }, 'face'],
  ];
  if (emotes) defs.push(...EMOTES.map(([n, g, m]) => [n, g, m]));
  const clips = new Map(), entries = [], sha = {};
  for (const [name, gen, meta] of defs) {
    const bytes = makeClip(core, name, gen);
    const h = await core.sha256(bytes);
    sha[name] = h;
    clips.set(h, bytes);
    entries.push({ sha256: h, file: `animations/clips/${name}.vrma`, name, duration: gen.seconds, ...meta, tracks: ['humanoid'], licence: 'CC0' });
  }
  const slot = (n) => [{ clip: sha[n], weight: 1, blendIn: 0.2 }];
  const doc = {
    format: 'vrmxa-animations', version: 1, clips: entries,
    sets: [
      { id: 'default', name: 'Default', default: true, priority: 0, requires: [], slots: { idle: [{ ...slot('idle')[0], weight: 3 }, { ...slot('idle-shift')[0], weight: 1 }, { ...slot('idle-breathe')[0], weight: 1 }], walk: slot('walk'), run: slot('run'), jump: slot('jump'), fall: slot('fall'), land: slot('land'), ...(actions ? Object.fromEntries(ACTION_DEFS.map(([n]) => [n, slot(n)])) : {}), ...(layers ? { greet: [{ ...slot('greet')[0], mask: 'arms' }], wave: [{ ...slot('greet')[0], mask: 'arms' }] } : {}), ...(emotes ? Object.fromEntries(EMOTES.map(([n, , , mask]) => [n, [{ ...slot(n)[0], mask }]])) : {}), ...(carry ? { carry: slot('carry') } : {}) } },
      { id: 'sword', name: 'With a sword', priority: 1, requires: ['sword'], slots: { idle: slot('idle-sword'), ...(layers ? { hold: [{ ...slot('idle-sword')[0], mask: 'upperBody' }] } : {}) } },
    ],
  };
  return { doc, clips, sha };
}

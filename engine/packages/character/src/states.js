// Expression states (VRMX-A §6.4, AB-A-0386): one word for how a character feels, shown by its face, its eyes, its mouth
// and its blush together. `readLook` reads what a bundle says its states look like, once per bundle; a `StateShow` puts
// one of them on one body and takes it off again. Which state, and how strongly, is the Character's (`ctrl.mood`,
// `ctrl.feel`, `showState`): everything here follows from that, so none of it is in a snapshot.
//
// The rules are vrmx-core's (`states`, `layers`, `edit`, injected as the rest of it is). Here they meet three.js:
//   face    a VRM expression of our own at the state's intensity: avatar.vrm's expression for the state, or, when a band
//           gives another face or a mouth state takes the mouth, the same shapes without the mouth's
//   eyes    the eye state's finished textures on their materials, what it hides, and its face shapes
//   mouth   the mouth state's face shapes, its sculpted offsets (into the positions), its textures; back to the
//           character's own while it speaks
//   blush   the opacity of the material avatar.vrm marks for it (D45)
import { CanvasTexture, DataTexture, MeshBasicMaterial, Object3D } from 'three';
import { drawable } from '@vrmxg/pictures';
import * as threeVrm from '@vrmxg/three-vrm';

const { VRMExpression } = /** @type {any} */ (threeVrm); // the vendored build's types don't list it

/** The names of our own expressions on a body: not the VRM's, so not in a snapshot's `expressions`. */
export const OWN = 'vrmxg.';
const VOWELS = ['aa', 'ih', 'ou', 'ee', 'oh'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** The glTF name of a material: the writer splits an iris by side, three-vrm copies a material for its outline. */
const baseName = (m) => m.name.replace(/ \((Outline|left eye)\)/g, '');

// ---------------------------------------------------------------- what a bundle says

/**
 * @typedef {{ pictures: Record<string, any>, hide: string[], morphs: Record<string, number> }} EyeLook by material name
 * @typedef {EyeLook & { offsets: { vertices: number, name: string, index: Uint32Array, delta: Float32Array } | null,
 *   lips: { material: string, size: number[], region: number[], picture: any } | null }} MouthLook
 */

/**
 * How a bundle's states look: its state documents, and each eye and mouth state as what to put on the model. Null for
 * a vrmx-core without the states.
 * @param {any} core vrmx-core: its main exports, with `states`, `layers` (and `edit`) as namespaces
 * @param {any} bundle readBundle's @param {{ pictures?: boolean }} [opts] pictures false: skip decoding (headless)
 */
export async function readLook(core, bundle, { pictures = true } = {}) {
  const S = core.states;
  if (!S) return null;
  const docs = S.statesOf(bundle), { eyes = null, mouth = null, edits = null } = bundle.docs ?? {};
  const load = pictures ? core.layers.pictureLoader(bundle.entries) : null;
  const sections = bundle.manifest.sections?.appearance ?? {};
  const hashOf = async (key) => { const b = bundle.entries.get(sections[key]?.file); return b ? core.sha256(b) : null; };
  const look = { docs, eyes, /** @type {Map<string, EyeLook>} */ eyeLooks: new Map(), /** @type {Map<string, MouthLook>} */ mouthLooks: new Map(), painted: null };
  const broken = (what, e) => console.warn(`${what} can't be shown: ${e.message}`);

  // eye states: the character's own, then those of its states
  for (const s of eyes?.states ?? []) if (s.name !== 'default') try { look.eyeLooks.set(s.name, eyeLook(core, eyes, s, load)); } catch (e) { broken(`eye state ${s.name}`, e); }
  const hashes = mouth || Object.keys(docs).length ? { skin: await hashOf('skin'), edits: await hashOf('edits') } : {};
  for (const s of mouth?.states ?? []) if (s.name !== 'default') try { look.mouthLooks.set(s.name, mouthLook(mouth, mouth, s, bundle.entries, load, hashes)); } catch (e) { broken(`mouth state ${s.name}`, e); }
  for (const doc of Object.values(docs)) {
    for (const [path, d] of Object.entries(S.stateEyesOf(bundle, doc))) if (d.states?.[0]) try { look.eyeLooks.set(path, eyeLook(core, d, d.states[0], load)); } catch (e) { broken(path, e); }
    for (const [path, d] of Object.entries(S.stateMouthOf(bundle, doc))) { const s = S.stateMouthState(d); if (s) try { look.mouthLooks.set(path, mouthLook(d, mouth, s, bundle.entries, load, hashes)); } catch (e) { broken(path, e); } }
    // finished art written into the state itself
    for (const part of [doc, ...Object.values(doc.bands ?? {})]) if (isObj(part?.eyes?.baked)) {
      try { look.eyeLooks.set(JSON.stringify(part.eyes), { ...baked(eyes?.targets ?? {}, part.eyes, load), morphs: {} }); } catch (e) { broken(`the eyes of ${doc.state}`, e); }
    }
  }
  // avatar.vrm from before D45: the blush is painted into its skin, and nothing raises it
  if (core.edit?.writeBlush && edits?.face) {
    const r = blushPrimitive(core, bundle.entries.get('avatar.vrm'), edits.face, docs);
    if (r) { look.painted = r.rest; look.avatar = r.bytes; }
  }
  return look;
}

/** A state's finished textures and what it hides, by material. */
function baked(targets, state, load) {
  const pictures = {};
  for (const [t, path] of Object.entries(state.baked ?? {})) if (load && typeof path === 'string' && targets[t]?.material) pictures[targets[t].material] = load(path);
  return { pictures, hide: (state.hide ?? []).map((t) => targets[t]?.material).filter(Boolean) };
}

/** One eye state (§6.1): its finished textures; flattened when the file keeps none for what it paints or scales. */
function eyeLook(core, doc, state, load) {
  const targets = doc.targets ?? {}, out = { ...baked(targets, state, load), morphs: state.morphs ?? {} };
  if (!load) return out;
  const L = core.layers;
  const painted = (state.layers ?? []).flatMap((l) => [l.target, ...(l.targets ?? []), ...Object.keys(l.images ?? {})]).filter(Boolean);
  if (state.from || painted.some((t) => !state.baked?.[t])) {
    // a state made from another scales its iris and highlight; the rest is as in the state it is made from
    const src = state.from && state.from !== 'default' ? doc.states.find((s) => s.name === state.from) : null;
    const from = src ? eyeLook(core, doc, src, load).pictures : {};
    const flat = L.flattenEyes(doc, load, { states: [state.name] })[state.name];
    out.pictures = { ...from, ...out.pictures };
    for (const [t, p] of Object.entries(flat)) if (targets[t]?.material) out.pictures[targets[t].material] = p;
  }
  return out;
}

/** One mouth state (§6.2). `own` is its document, `doc` the character's mouth document, for what `own` leaves out. */
function mouthLook(own, doc, state, entries, load, hashes) {
  const targets = own.targets ?? doc?.targets ?? {}, mesh = own.mesh ?? doc?.mesh;
  const out = { ...baked({ mouth: targets.mouth }, state, load), morphs: state.morphs ?? {}, offsets: null, lips: null };
  const bytes = state.offsets && entries.get(state.offsets.file);
  if (bytes && mesh) {
    const n = Math.floor(bytes.byteLength / 16), v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const index = new Uint32Array(n), delta = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { index[i] = v.getUint32(i * 16, true); for (let k = 0; k < 3; k++) delta[i * 3 + k] = v.getFloat32(i * 16 + 4 + k * 4, true); }
    out.offsets = { vertices: mesh.vertices, name: mesh.name, index, delta };
  }
  // a lips patch made over another skin or head is left out (§6.2 `baked.of`)
  const of = state.baked?.of ?? {}, stale = ['skin', 'edits'].some((k) => of[k] && of[k] !== hashes[k]);
  if (load && state.baked?.lips && targets.lips?.region && !stale) out.lips = { material: targets.lips.material, size: targets.lips.size, region: targets.lips.region, picture: load(state.baked.lips) };
  return out;
}

/** What a blush at `t` needs over one painted into the skin at `r`: what is missing, never less than nothing. */
const over = (t, r) => (t > r ? (t - r) / (1 - r) : 0);

/**
 * An older avatar.vrm whose states give a blush: with D45's primitive added, at nothing while the character is at rest
 * (its own blush is in the skin, and can be raised but not lowered). → { bytes, rest } or null when it needs none.
 */
function blushPrimitive(core, vrm, face, docs) {
  const E = core.edit, plan = E.blushPlan(face, docs);
  if (!plan || !Object.keys(plan.targets).length) return null;
  const { json, bin } = core.parseGlb(vrm);
  if ((json.materials ?? []).some((m) => m.extras?.[E.BLUSH_MARK])) return null;
  const cheeks = E.faceLandmarks(json, bin)?.cheekUV, state = { bin };
  const targets = Object.fromEntries(Object.entries(plan.targets).map(([s, t]) => [s, over(t, plan.rest)]));
  if (!cheeks || !E.writeBlush(json, state, cheeks, { ...plan, rest: 0, targets })) return null;
  return { bytes: core.buildGlb(json, state.bin), rest: plan.rest };
}

// ---------------------------------------------------------------- one state on one body

export class StateShow {
  /** @param {any} core @param {any} node the Character, with its `vrm` @param {any} look readLook's, or null (a plain VRM) */
  constructor(core, node, look) {
    this.core = core; this.node = node; this.vrm = node.vrm; this.look = look;
    this.key = ''; // what is shown; '' nothing
    const em = this.em = this.vrm.expressionManager ?? null;
    for (const e of em?.expressions ?? []) e.clearAppliedWeight(); // every material at what the file gave it, to read it
    /** material name → [{ material, map, shade }]: what the body came with */ this.materials = new Map();
    /** @type {{ material: any, rest: number }[]} */ this.blush = [];
    this.vrm.scene.traverse((o) => {
      for (const m of [o.material].flat()) {
        if (!m) continue;
        const list = this.materials.get(baseName(m)) ?? [];
        if (list.some((x) => x.material === m)) continue;
        const shade = m.shadeMultiplyTexture, map = m.map ?? null;
        this.materials.set(baseName(m), [...list, { material: m, map, shade: map && shade && shade.source === map.source ? shade : null }]);
        if (m.userData?.vrmxaBlush) this.blush.push({ material: m, rest: m.opacity });
      }
    });
    this.rig();
    /** the face at its weight */ this.face = new VRMExpression(`${OWN}face`);
    /** the eye and mouth states' shapes and the blush, whole */ this.parts = new VRMExpression(`${OWN}parts`);
    em?.registerExpression(this.face); em?.registerExpression(this.parts);
    /** @type {Map<any, any>} picture → the texture made of it, per material */ this.textures = new Map();
    /** @type {{ attribute: any, index: Uint32Array, was: Float32Array } | null} */ this.sculpted = null;
    /** Textures no material holds at the moment: the host disposes them with the world, as it does what left it. */
    this.spare = new Object3D();
    /** @type {any} */ (this.spare).material = [];
    node.tree?.detach?.(this.spare);
  }

  /**
   * The body's face shapes and expressions as the glTF JSON vrmx-core reads them, with "nodes" numbered here. A mesh of
   * several primitives is a Group of them; a shape name another mesh has already used gets the node's number.
   */
  rig() {
    const groups = new Map(), nodeOf = new Map();
    this.vrm.scene.traverse((o) => {
      if (!o.isMesh || !o.morphTargetInfluences?.length) return;
      const names = Object.entries(o.morphTargetDictionary ?? {}).sort((a, b) => a[1] - b[1]).map(([k]) => k);
      const key = o.parent?.isGroup && o.parent !== this.vrm.scene ? `${o.parent.uuid}|${names.join('|')}` : o.uuid;
      if (!groups.has(key)) groups.set(key, { names, primitives: [] });
      groups.get(key).primitives.push(o);
    });
    /** @type {any[][]} node → its primitives */ this.primitives = [...groups.values()].map((g) => g.primitives);
    this.primitives.forEach((list, i) => list.forEach((o) => nodeOf.set(o, i)));
    /** each shape's weight with no expression applied */ this.weights = this.primitives.map((list) => [...list[0].morphTargetInfluences]);
    const used = new Set(), meshes = [...groups.values()].map(({ names }, i) => ({
      extras: { targetNames: names.map((n) => { const k = n.split('.').pop(), u = used.has(k) ? `${k}@${i}` : k; used.add(u); return u; }) },
    }));
    const preset = {};
    for (const e of this.em?.expressions ?? []) preset[e.expressionName] = { morphTargetBinds: e.binds.filter((b) => b.primitives?.length).map((b) => ({ node: nodeOf.get(b.primitives[0]), index: b.index, weight: b.weight })) };
    /** @type {any} */ this.json = { nodes: meshes.map((_, mesh) => ({ mesh })), meshes, extensions: { VRMC_vrm: { expressions: { preset } } } };
  }

  /** vrmx-core's binds as an expression's, over the shape's own weight in the file (a face edited with one: three-vrm's would zero it). */
  morphs(binds) {
    return binds.map(({ node, index, weight }) => {
      const list = this.primitives[node], rest = this.weights[node][index];
      return {
        applyWeight(w) { for (const o of list) o.morphTargetInfluences[index] += weight * w; },
        clearAppliedWeight() { for (const o of list) o.morphTargetInfluences[index] = rest; },
      };
    });
  }

  /**
   * The eye look a state's `eyes` asks for (§6.4): by name, by kind (an alias's kind falls back to the state's own), or
   * the state's own; null the character's default eyes. What the character doesn't have is the table's kind.
   * @returns {any}
   */
  eyesOf(eyes, table) {
    if (eyes == null) return null;
    const { eyeLooks, eyes: doc } = this.look ?? {}, L = this.core.layers;
    const kind = (k) => { const s = doc ? L.findEyeState(doc, { kind: k }) : null; return s ? eyeLooks.get(s.name) ?? null : undefined; };
    if (isObj(eyes) && eyes.kind) { const l = kind(eyes.kind); return l === undefined ? ('else' in eyes ? this.eyesOf(eyes.else, table) : null) : l; }
    if (eyes === 'default') return null;
    return eyeLooks?.get(typeof eyes === 'string' ? eyes : eyes.file ?? JSON.stringify(eyes)) ?? (table ? kind(table) ?? null : null);
  }

  /** What a feeling looks like on this body: vrmx-core's stateLook, with the character's own blush. */
  lookOf(/** @type {{ state: string, intensity: number, eyes?: string, voice?: string }} */ { state, intensity, eyes, voice }) {
    const rest = this.look?.painted ?? this.blush[0]?.rest ?? 0;
    return this.core.states.stateLook(state, intensity, { doc: this.look?.docs[state] ?? null, alias: eyes || voice ? { eyes, voice } : null, rest });
  }

  /** Show a feeling ({ state, intensity, eyes?, voice? }), or none. Called each step before the VRM's own update. */
  show(feeling) {
    const speaking = !!feeling && (this.node.speaking || VOWELS.some((v) => (this.em?.getValue(v) ?? 0) > 0));
    const key = feeling ? JSON.stringify([feeling.state, feeling.intensity, feeling.eyes ?? null, speaking]) : '';
    if (key === this.key) return;
    this.key = key;
    this.clear();
    if (!feeling) return;
    const S = this.core.states, look = this.lookOf(feeling), table = S.STATE_TABLE[look.state];
    const eyes = look.showEyes ? this.eyesOf(look.eyes, table.eyes) : null;
    const mouth = look.showMouth ? this.look?.mouthLooks.get(isObj(look.mouth) ? look.mouth.file : look.mouth) ?? null : null;
    if (this.em) {
      this.showFace(look, table, !!mouth);
      // the eye state's and the mouth state's shapes add to the face's; speech takes the mouth back
      const shapes = {};
      for (const p of [eyes, speaking ? null : mouth]) for (const [k, w] of Object.entries(p?.morphs ?? {})) shapes[k] = (shapes[k] ?? 0) + w;
      for (const b of this.morphs(S.faceBinds({ morphs: shapes }, this.json).binds)) this.parts.addBind(b);
      if (look.blush !== null) for (const b of this.blush) this.parts.addBind(opacityBind(b, this.look?.painted == null ? look.blush : over(look.blush, this.look.painted)));
      this.parts.weight = 1;
    }
    this.put(eyes);
    if (mouth && !speaking) { this.put(mouth); this.sculpt(mouth.offsets); this.patch(mouth.lips); }
  }

  /** A state's face as an expression of this body, for a VRM without one: the table's (§6.4). */
  addFace(name) {
    const e = new VRMExpression(name), S = this.core.states;
    for (const b of this.morphs(S.faceBinds(S.STATE_TABLE[name].face, this.json).binds)) e.addBind(b);
    this.em.registerExpression(e);
  }

  /** The face: avatar.vrm's expression for the state, unless a band gives another or the mouth is a mouth state's. */
  showFace(look, table, mouthFree) {
    const S = this.core.states, written = this.em.getExpression(look.vrm), f = this.face;
    const own = this.look?.docs[look.state]?.face ?? table.face;
    const from = written && same(look.face, own) ? written : null;
    const colours = from ? from.binds.filter((b) => !b.primitives && !b.material?.userData?.vrmxaBlush) : []; // the blush is ours (the same bind, with the bands)
    const shapes = from && !mouthFree ? from.binds.filter((b) => b.primitives)
      : this.morphs(S.faceBinds(from ? { expressions: { [look.vrm]: 1 } } : look.face, this.json, { mouthFree }).binds);
    for (const b of [...shapes, ...colours]) f.addBind(b);
    const flags = from ?? look.face ?? {};
    f.isBinary = !!flags.isBinary;
    for (const k of ['overrideBlink', 'overrideLookAt', 'overrideMouth']) f[k] = flags[k] ?? 'none';
    f.weight = look.intensity;
  }

  /** Every part back as the body came. */
  clear() {
    for (const e of [this.face, this.parts]) { e.clearAppliedWeight(); e.weight = 0; for (const b of [...e.binds]) e.deleteBind(b); }
    for (const list of this.materials.values()) for (const x of list) if (x.put) { x.material.map = x.map; if (x.shade) x.material.shadeMultiplyTexture = x.shade; x.material.visible = true; x.put = false; }
    const s = this.sculpted;
    if (s) { s.index.forEach((v, i) => s.attribute.setXYZ(v, s.was[i * 3], s.was[i * 3 + 1], s.was[i * 3 + 2])); s.attribute.needsUpdate = true; this.sculpted = null; }
  }

  /** Finished textures on their materials, and the ones it hides not drawn. A material without a texture keeps none. */
  put(look) {
    for (const [name, picture] of Object.entries(look?.pictures ?? {})) this.swap(name, picture, (map) => like(map, new DataTexture(picture.data, picture.width, picture.height)));
    for (const name of look?.hide ?? []) for (const x of this.materials.get(name) ?? []) { x.material.visible = false; x.put = true; }
  }
  swap(name, key, make) {
    for (const x of this.materials.get(name) ?? []) {
      if (!x.map) continue;
      const id = `${x.material.uuid}`, made = this.textures.get(key) ?? new Map();
      this.textures.set(key, made);
      if (!made.has(id)) { const t = make(x.map); if (!t) continue; made.set(id, t); this.keep(t); this.keep(x.map); }
      x.material.map = made.get(id);
      if (x.shade) x.material.shadeMultiplyTexture = x.material.map;
      x.put = true;
    }
  }
  keep(map) { const m = /** @type {any} */ (this.spare).material; if (!m.some((x) => x.map === map)) m.push(new MeshBasicMaterial({ map })); }

  /** A sculpted mouth: its offsets added to the face mesh's positions (every primitive of it shares them). */
  sculpt(o) {
    if (!o) return;
    const plain = (s) => s.replace(/\W/g, ''), fits = this.primitives.filter((list) => list[0].geometry.attributes.position.count === o.vertices);
    const mesh = (fits.find((list) => plain(list[0].name).startsWith(plain(o.name))) ?? fits[0])?.[0];
    if (!mesh) return; // made for another mesh
    const a = mesh.geometry.attributes.position, was = new Float32Array(o.index.length * 3);
    o.index.forEach((v, i) => {
      was[i * 3] = a.getX(v); was[i * 3 + 1] = a.getY(v); was[i * 3 + 2] = a.getZ(v);
      a.setXYZ(v, was[i * 3] + o.delta[i * 3], was[i * 3 + 1] + o.delta[i * 3 + 1], was[i * 3 + 2] + o.delta[i * 3 + 2]);
    });
    a.needsUpdate = true;
    this.sculpted = { attribute: a, index: o.index, was };
  }

  /** The patch of skin around the mouth: finished pixels, flattened over the skin (§6.2), so they take the region's place. */
  patch(lips) {
    if (!lips) return;
    this.swap(lips.material, lips, (map) => {
      const image = map.image;
      if (typeof OffscreenCanvas !== 'function' || !image?.width) return null; // headless
      const c = new OffscreenCanvas(image.width, image.height), g = c.getContext('2d'), p = lips.picture;
      const part = new OffscreenCanvas(p.width, p.height);
      part.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
      const [x, y, w, h] = lips.region.map((v, i) => (v * (i % 2 ? image.height : image.width)) / lips.size[i % 2]);
      g.drawImage(drawable(image), 0, 0);
      g.clearRect(x, y, w, h);
      g.drawImage(part, x, y, w, h);
      return like(map, new CanvasTexture(/** @type {any} */ (c)));
    });
  }
}

/** A texture drawn as another is: its sampler, colour space and transform (a glTF image: not flipped). */
function like(map, t) {
  for (const k of ['wrapS', 'wrapT', 'magFilter', 'minFilter', 'anisotropy', 'colorSpace', 'channel', 'flipY', 'generateMipmaps', 'premultiplyAlpha', 'rotation']) t[k] = map[k];
  t.offset.copy(map.offset); t.repeat.copy(map.repeat); t.center.copy(map.center);
  t.needsUpdate = true;
  return t;
}

/** A material's opacity as an expression bind: from what it came with to `target` at weight 1. */
function opacityBind({ material, rest }, target) {
  return { applyWeight(w) { material.opacity += (target - rest) * w; }, clearAppliedWeight() { material.opacity = rest; } };
}

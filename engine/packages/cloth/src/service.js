// The "cloth" service: moves the skirts and dresses of the characters that want it as cloth, in place of their springs.
//
// While a body loads, the character library hands it over (`onBody`) and what hangs from her hips is worked out: 50 ms,
// off the step. In a step every node moves first; then `afterNodes` moves the cloth on her as she stands. The first
// step she has a body in, and the first after she was set down somewhere else, hangs it anew. Her springs run on
// underneath: a character's own state is what it was, and the garment can go back to them at once.
//
// State: for each such character the anchors' places, speeds and turns (15 KB), the place they are counted from, and how
// far she came in the last step. A restored world goes on from them once
// her bones are back where they were.
import { Matrix4, Vector3 } from 'three';
import { flatten } from '@vrmxg/scene';
import { JUMP, planCloth } from './wear.js';

/** Does a character with these props move her clothes as cloth, in a game that says `game`? @param {any} props @param {string | null | undefined} game */
const wants = (props, game) => (props?.cloth ?? game) === 'live';

/**
 * Does a scene need the service? Only such a scene gets it: it has state, which is in the world hashes, so no other
 * scene's hashes move.
 * @param {any} doc a .vrmxs document @param {Map<string, any>} [prefabs]
 * @param {string | false | null} [game] game.json's "cloth"; false: never
 */
export function wantsCloth(doc, prefabs = new Map(), game = null) {
  if (game === false) return false;
  let nodes = doc.nodes ?? [];
  if (nodes.some((n) => n.type === 'Instance')) { try { nodes = flatten(doc, prefabs).nodes; } catch { /* instantiate names the prefab that isn't there */ } }
  return nodes.some((n) => n.type === 'Character' && wants(n.props, game));
}

const _v = new Vector3(), _w = new Vector3(), _hips = new Vector3();

export class ClothService {
  /** @param {import('@vrmxg/core').SceneTree} tree @param {{ game?: string | null }} [o] */
  constructor(tree, { game = null } = {}) {
    this.tree = tree;
    /** What a character without a setting of its own does: 'live', or 'springs' (none). */ this.game = game;
    /** body → what was worked out for it (null: nothing hangs). @type {WeakMap<any, import('./wear.js').LiveCloth | null>} */ this.planned = new WeakMap();
    /** character id → what moves on it now. @type {Map<string, { vrm: any, cloth: import('./wear.js').LiveCloth, was: Matrix4, moved: Vector3 }>} */ this.moving = new Map();
    /** Restored, for characters whose bones aren't back yet. @type {Record<string, any> | null} */ this.restored = null;
    /** @type {any[]} */ this.characters = [];
    this.version = -1;
  }

  /** A body was parsed for character `id`: works out its cloth before it is put on. The character library calls this. */
  async body(vrm, id = null, props = null) {
    const p = props ?? this.tree.find(id)?.props ?? null;
    if (!wants(p, this.game)) return;
    this.planned.set(vrm, await planCloth(vrm));
  }

  /** The characters whose clothes move now, in tree order. */
  *worn() {
    if (this.version !== this.tree.structureVersion) {
      this.version = this.tree.structureVersion;
      this.characters = this.tree.all().filter((n) => n.type === 'Character');
      for (const [id, m] of this.moving) if (!this.characters.some((n) => n.id === id)) { m.cloth.dispose(); this.moving.delete(id); }
    }
    for (const n of this.characters) {
      const cloth = n.vrm ? this.planned.get(n.vrm) : null;
      if (cloth && wants(n.props, this.game) && lifeSize(n)) yield { n, cloth };
      else if (this.moving.has(n.id)) this.letGo(n);
    }
  }

  /** Back to springs: she was told to, or wears something else. */
  letGo(n) {
    const m = this.moving.get(n.id);
    if (m.vrm === n.vrm) m.cloth.wear(false); else m.cloth.dispose();
    this.moving.delete(n.id);
  }

  physicsProcess() { this.catchUp(); }

  afterNodes(dt) {
    for (const { n, cloth } of this.worn()) {
      n.object3d.updateWorldMatrix(true, true);
      const floor = n.object3d.matrixWorld.elements[13], hips = n.vrm.humanoid.getRawBoneNode('hips').matrixWorld;
      const m = this.moving.get(n.id), anew = !m || m.vrm !== n.vrm || setDownElsewhere(m, hips);
      _hips.setFromMatrixPosition(hips);
      const moved = (m?.moved ?? new Vector3()).copy(_hips).sub(m ? _v.setFromMatrixPosition(m.was) : _hips);
      if (anew) {
        if (m && m.vrm !== n.vrm) m.cloth.dispose();
        cloth.hang(floor, _hips); // at rest, the same in every run
        this.moving.set(n.id, { vrm: n.vrm, cloth, was: (m?.was ?? new Matrix4()).copy(hips), moved });
        continue;
      }
      cloth.step(dt * this.tree.scaleOf(n), floor, _hips, moved);
      m.was.copy(hips);
    }
  }

  /** The host draws the world at α, between the last two steps (1: the last). Presentation only. */
  blend(alpha) {
    this.catchUp();
    for (const { cloth } of this.moving.values()) cloth.show(alpha);
  }

  /** The world is let go: every garment gets its own look back (what takes a world down walks the scene), and the cloth's is freed. */
  dispose() {
    for (const { cloth } of this.moving.values()) cloth.dispose();
    for (const n of this.tree.all()) if (n.type === 'Character' && n.vrm) this.planned.get(n.vrm)?.dispose();
    this.moving.clear();
    this.planned = new WeakMap();
  }

  // ---------------------------------------------------------------- state

  getState() {
    const out = {};
    if (this.restored) return this.restored; // captured again before the next step
    for (const n of this.tree.all()) { const m = this.moving.get(n.id); if (m && m.vrm === n.vrm) out[n.id] = { ...m.cloth.getState(), moved: m.moved.toArray() }; }
    return out;
  }

  /** The world's nodes are set after its services: the cloth follows when it is next needed. */
  setState(s) { this.restored = s; }

  catchUp() {
    const s = this.restored;
    if (!s) return;
    this.restored = null;
    for (const { n, cloth } of this.worn()) {
      const m = this.moving.get(n.id);
      if (m && m.vrm !== n.vrm) m.cloth.dispose();
      if (!s[n.id]) { if (m) { this.moving.delete(n.id); if (m.vrm === n.vrm) cloth.wear(false); } continue; } // wasn't hung yet
      n.object3d.updateWorldMatrix(true, true);
      cloth.setState(s[n.id], n.object3d.matrixWorld.elements[13]);
      this.moving.set(n.id, { vrm: n.vrm, cloth, was: (m?.was ?? new Matrix4()).copy(n.vrm.humanoid.getRawBoneNode('hips').matrixWorld), moved: new Vector3().fromArray(s[n.id].moved) });
    }
  }
}

/** The solver works in metres on a body of its own size: a character drawn larger or smaller keeps its springs. */
function lifeSize(n) {
  const s = n.object3d.getWorldScale(_v);
  return Math.abs(s.x - 1) < 1e-3 && Math.abs(s.y - 1) < 1e-3 && Math.abs(s.z - 1) < 1e-3;
}

/** Was she put somewhere else in this step (further than she went in the one before, or she is falling), or turned by more than a quarter turn? */
function setDownElsewhere({ was, moved }, is) {
  _w.setFromMatrixPosition(is).sub(_v.setFromMatrixPosition(was));
  if (_w.lengthSq() > JUMP * JUMP && _w.distanceToSquared(moved) > JUMP * JUMP) return true;
  const a = was.elements, b = is.elements;
  return a[8] * b[8] + a[9] * b[9] + a[10] * b[10] < 0;
}

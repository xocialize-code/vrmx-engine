// The closet tests' world: Mira in a small scene with a sword to take, her closet filled with clothes vrmx-core's outfit
// builder makes here (nothing is committed), and checks that the simulation and the closet agree on what is worn. Skips
// without vrmx-specification's spec.vrm and vrmx-core beside this repository.
import assert from 'node:assert/strict';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree } from '@vrmxg/core';
import { installInput, VirtualDevice } from '@vrmxg/input';
import { installCharacters } from '@vrmxg/character';
import { installItems } from '@vrmxg/item';
import { installInteraction } from '@vrmxg/interact';
import { loadRapier, installPhysics } from '@vrmxg/physics';
import { installCloset } from '../src/index.js';
import { fixture } from '../../item/test/fixtures.mjs';
import { available, vrmxaCore, read, testAnimations, PATHS } from '../../character/test/fixtures.mjs';

installPortableMath();
export const OK = available('core', 'coreAnim', 'spec', 'full');
export const SKIP = OK ? false : 'needs vrmx-specification\'s spec.vrm and vrmx-core beside this repository';
const beside = (file) => import(PATHS.core.replace(/index\.js$/, file));
export const [R, core, closetLib, outfit, glb, png, sheet] = OK
  ? await Promise.all([loadRapier(), vrmxaCore(), beside('closet/index.js'), beside('outfit/index.js'), beside('glb.js'), beside('edit/png.js'), beside('vrmxw.js')])
  : [];
export const spec = OK ? read('spec') : null;
export const anims = OK ? await testAnimations(core, { actions: true }) : null;
export const TOP = 'b11a6647-7168-4dea-916b-70eccf5182ae', FIXTURE_SWORD = '2de0bbfe-3b3f-49db-a82f-1964608c2927', SWORD = 'bd8b3324-19a4-4e23-aac2-edb16bbaba16';
export const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ID = { over: uuid(1), over2: uuid(2), trousers: uuid(3), tights: uuid(4), skirt: uuid(5), dress: uuid(6), swinging: uuid(7), clip: uuid(8), band: uuid(9), tail: uuid(10) };
export const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };

const made = new Map();
/** A garment by vrmx-core's outfit builder, as .vrmxw bytes (built once). */
export async function garment(name) {
  if (made.has(name)) return made.get(name);
  const [preset, values] = { over: ['hoodie', { overTop: 'yes' }], over2: ['hoodie', { overTop: 'yes' }], trousers: ['pants', {}], tights: ['leggings', {}], skirt: ['skirt', {}], dress: ['dress', {}], swinging: ['skirt', { swing: 1 }], tail: ['cattail', { swing: 1 }] }[name];
  const { bytes } = await outfit.outfitItem(spec, outfit.newRecipe(preset, { values }), { meta: META, id: ID[name], name });
  made.set(name, bytes);
  return bytes;
}
/** Something made with a hairstyle (VRMX-W §11 origin.withHair): the fixture sword as a hair clip, pinned, or a garment worn as an accessory. */
export async function withHair(bytes, id, name, over = {}) {
  const it = await sheet.readItem(bytes);
  Object.assign(it.manifest, { id, name, origin: { ...(it.manifest.origin ?? {}), made: 'authored', withHair: uuid(99) } }, over);
  return sheet.writeItem(it);
}

/** Mira's bundle with these in her closet, and (optionally) another set of them worn and drawn. */
export async function mira({ closet = [], wear = null, edit = null } = {}) {
  const b = await core.readBundle(read('full'));
  for (const bytes of closet) await closetLib.addItem(b, bytes, { spec });
  if (wear) {
    for (const id of closetLib.closetOf(b).worn.items) await closetLib.takeOff(b, id);
    for (const id of wear) await closetLib.putOn(b, id);
  }
  await edit?.(b);
  if (wear) await closetLib.redrawAvatar(b, { spec });
  return core.writeBundle(b);
}

export async function world(bytes, { latency = 30, animations = anims, sword = fixture('items/sword-world.vrmxw'), canDraw = true, props = null, services = null } = {}) {
  const files = { 'mira.vrmxa': bytes, 'items/sword-world.vrmxw': sword };
  const tree = new SceneTree({ registry: m0Registry(), seed: 4 });
  const input = installInput(tree);
  installPhysics(tree, R);
  const items = installItems(tree, { resolve: (ref) => files[ref], vrmxaCore: core, stubTextures: true });
  const chars = installCharacters(tree, { resolve: (ref) => files[ref], vrmxaCore: core, stubTextures: true });
  chars.setAnimations('mira.vrmxa', animations);
  services?.(tree); // what another package's tests add, before anything is prepared
  installInteraction(tree);
  const closet = installCloset(tree, { vrmxaCore: core, closet: closetLib, spec: canDraw ? spec : null, latency, stubTextures: true });
  /** every body drawn at run time, as bytes */ const drawn = [], parse = chars.parseBody;
  chars.parseBody = (b, ...whose) => { drawn.push(b); return parse.call(chars, b, ...whose); };
  const doc = {
    format: 'vrmxs', version: 1, id: 'wearing',
    assets: [{ id: 'sword', type: 'vrmxw', ref: 'items/sword-world.vrmxw' }, { id: 'mira', type: 'vrmxa', ref: 'mira.vrmxa' }],
    nodes: [
      { id: 'floor', type: 'Collider', transform: { p: [0, -0.1, 0] }, props: { shape: 'box', size: [30, 0.2, 30] } },
      { id: 'sword', type: 'Item', asset: 'sword', transform: { p: [0, 0, 1] } },
      { id: 'mira', type: 'Character', asset: 'mira', behaviours: [{ use: 'player' }], ...(props ? { props } : {}) },
    ],
  };
  await items.prepare(doc); await chars.prepare(doc); await closet.prepare(doc);
  tree.instantiate(doc);
  await closet.showWorn();
  return { tree, closet, drawn, dev: input.addDevice(new VirtualDevice()), mira: tree.find('mira') };
}
/** Run until every swap asked for has landed. */
export async function land(w) { while (w.closet.jobs.length) if (!w.tree.step()) await w.tree.settle(); await w.tree.settle(); }
/** What the simulation says is worn, once landed, after checking the closet says the same items in the same states. */
export async function worn(w) {
  await land(w);
  const c = w.closet.closetOf('mira'), state = (id) => c.worn.states[id] ?? c.items.find((e) => e.id === id).states?.[0]?.name ?? null;
  const sim = w.closet.wornBy('mira');
  assert.deepEqual(sim.map((x) => [x.id, x.state]), c.worn.items.map((id) => [id, state(id)]), 'the simulation and the closet say the same is worn, in the same order');
  assert.deepEqual(closetLib.slotProblems(c, sim.map((x) => x.id)), [], 'and it can be worn together');
  return sim.map((x) => x.id).filter((id) => id !== FIXTURE_SWORD).sort();
}
export const set = (...ids) => ids.sort();

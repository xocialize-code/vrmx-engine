// The wearing rules at run time, as vrmx-core has them since 4f9ba37 (AB-A-0387, 0398, 0399, 0402, 0412). What the
// simulation says is worn and what the character's closet says must be the same items after every operation: the
// service takes the rules from vrmx-core's closet and keeps no copy. The clothes are built here by vrmx-core's outfit
// builder, so nothing is committed. Skips without vrmx-specification's spec.vrm and vrmx-core beside this repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree } from '@vrmxg/core';
import { installInput, VirtualDevice } from '@vrmxg/input';
import { installCharacters } from '@vrmxg/character';
import { installItems } from '@vrmxg/item';
import { installInteraction } from '@vrmxg/interact';
import { loadRapier, installPhysics } from '@vrmxg/physics';
import { captureWorld, restoreWorld, recordRun, recordRunAsync, compareRuns } from '@vrmxg/snapshot';
import { installCloset } from '../src/index.js';
import { fixture } from '../../item/test/fixtures.mjs';
import { available, vrmxaCore, read, testAnimations, PATHS } from '../../character/test/fixtures.mjs';

installPortableMath();
const OK = available('core', 'coreAnim', 'spec', 'full');
const SKIP = OK ? false : 'needs vrmx-specification\'s spec.vrm and vrmx-core beside this repository';
const beside = (file) => import(PATHS.core.replace(/index\.js$/, file));
const [R, core, closetLib, outfit, glb, png, sheet] = OK
  ? await Promise.all([loadRapier(), vrmxaCore(), beside('closet/index.js'), beside('outfit/index.js'), beside('glb.js'), beside('edit/png.js'), beside('vrmxw.js')])
  : [];
const spec = OK ? read('spec') : null;
const anims = OK ? await testAnimations(core, { actions: true }) : null;
const TOP = 'b11a6647-7168-4dea-916b-70eccf5182ae', FIXTURE_SWORD = '2de0bbfe-3b3f-49db-a82f-1964608c2927', SWORD = 'bd8b3324-19a4-4e23-aac2-edb16bbaba16';
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ID = { over: uuid(1), over2: uuid(2), trousers: uuid(3), tights: uuid(4), skirt: uuid(5), dress: uuid(6), swinging: uuid(7), clip: uuid(8), band: uuid(9), tail: uuid(10) };
const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };

const made = new Map();
/** A garment by vrmx-core's outfit builder, as .vrmxw bytes (built once). */
async function garment(name) {
  if (made.has(name)) return made.get(name);
  const [preset, values] = { over: ['hoodie', { overTop: 'yes' }], over2: ['hoodie', { overTop: 'yes' }], trousers: ['pants', {}], tights: ['leggings', {}], skirt: ['skirt', {}], dress: ['dress', {}], swinging: ['skirt', { swing: 1 }], tail: ['cattail', { swing: 1 }] }[name];
  const { bytes } = await outfit.outfitItem(spec, outfit.newRecipe(preset, { values }), { meta: META, id: ID[name], name });
  made.set(name, bytes);
  return bytes;
}
/** Something made with a hairstyle (VRMX-W §11 origin.withHair): the fixture sword as a hair clip, pinned, or a garment worn as an accessory. */
async function withHair(bytes, id, name, over = {}) {
  const it = await sheet.readItem(bytes);
  Object.assign(it.manifest, { id, name, origin: { ...(it.manifest.origin ?? {}), made: 'authored', withHair: uuid(99) } }, over);
  return sheet.writeItem(it);
}

/** Mira's bundle with these in her closet, and (optionally) another set of them worn and drawn. */
async function mira({ closet = [], wear = null, edit = null } = {}) {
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

async function world(bytes, { latency = 30 } = {}) {
  const files = { 'mira.vrmxa': bytes, 'items/sword-pickup.vrmxi': fixture('items/sword-pickup.vrmxi') };
  const tree = new SceneTree({ registry: m0Registry(), seed: 4 });
  const input = installInput(tree);
  installPhysics(tree, R);
  const items = installItems(tree, { resolve: (ref) => files[ref], vrmxaCore: core, stubTextures: true });
  const chars = installCharacters(tree, { resolve: (ref) => files[ref], vrmxaCore: core, stubTextures: true });
  chars.setAnimations('mira.vrmxa', anims);
  installInteraction(tree);
  const closet = installCloset(tree, { vrmxaCore: core, closet: closetLib, spec, latency, stubTextures: true });
  /** every body drawn at run time, as bytes */ const drawn = [], parse = chars.parseBody;
  chars.parseBody = (b) => { drawn.push(b); return parse.call(chars, b); };
  const doc = {
    format: 'vrmxs', version: 1, id: 'wearing',
    assets: [{ id: 'sword', type: 'vrmxi', ref: 'items/sword-pickup.vrmxi' }, { id: 'mira', type: 'vrmxa', ref: 'mira.vrmxa' }],
    nodes: [
      { id: 'floor', type: 'Collider', transform: { p: [0, -0.1, 0] }, props: { shape: 'box', size: [30, 0.2, 30] } },
      { id: 'sword', type: 'Item', asset: 'sword', transform: { p: [0, 0, 1] } },
      { id: 'mira', type: 'Character', asset: 'mira', behaviours: [{ use: 'player' }] },
    ],
  };
  await items.prepare(doc); await chars.prepare(doc); await closet.prepare(doc);
  tree.instantiate(doc);
  await closet.showWorn();
  return { tree, closet, drawn, dev: input.addDevice(new VirtualDevice()), mira: tree.find('mira') };
}
/** Run until every swap asked for has landed. */
async function land(w) { while (w.closet.jobs.length) if (!w.tree.step()) await w.tree.settle(); await w.tree.settle(); }
/** What the simulation says is worn, once landed, after checking the closet says the same items in the same states. */
async function worn(w) {
  await land(w);
  const c = w.closet.closetOf('mira'), state = (id) => c.worn.states[id] ?? c.items.find((e) => e.id === id).states?.[0]?.name ?? null;
  const sim = w.closet.wornBy('mira');
  assert.deepEqual(sim.map((x) => [x.id, x.state]), c.worn.items.map((id) => [id, state(id)]), 'the simulation and the closet say the same is worn, in the same order');
  assert.deepEqual(closetLib.slotProblems(c, sim.map((x) => x.id)), [], 'and it can be worn together');
  return sim.map((x) => x.id).filter((id) => id !== FIXTURE_SWORD).sort();
}
const set = (...ids) => ids.sort();

test('legwear stays on under a skirt and a dress; trousers and legwear take each other\'s place (VRMX-A D48)', { skip: SKIP }, async () => {
  const w = await world(await mira({ closet: [await garment('trousers'), await garment('tights'), await garment('skirt'), await garment('dress')] }), { latency: 2 });
  const on = async (id) => { w.closet.equip(w.mira, id); return worn(w); };
  assert.deepEqual(await on(ID.tights), set(TOP, ID.tights));
  assert.deepEqual(await on(ID.skirt), set(TOP, ID.tights, ID.skirt), 'a skirt goes over tights');
  assert.deepEqual(await on(ID.trousers), set(TOP, ID.trousers), 'trousers take off the skirt (its slot) and the tights (D48c: by type)');
  assert.deepEqual(await on(ID.tights), set(TOP, ID.tights), 'and tights take off trousers');
  assert.deepEqual(await on(ID.dress), set(ID.dress, ID.tights), 'a dress takes off the top, not the tights');
});

test('two tops are worn together when their layers differ, one top per layer, over a dress too (VRMX-A D49, D50)', { skip: SKIP }, async () => {
  const w = await world(await mira({ closet: [await garment('over'), await garment('over2'), await garment('dress')] }), { latency: 2 });
  const on = async (id) => { w.closet.equip(w.mira, id); return worn(w); };
  assert.deepEqual(await on(ID.over), set(TOP, ID.over), 'a layer 1 top goes over the top');
  assert.deepEqual(await on(ID.over2), set(TOP, ID.over2), 'another of layer 1 takes the first one\'s place only');
  assert.deepEqual(await on(TOP), set(TOP, ID.over2), 'putting on one already worn changes nothing');
  assert.deepEqual(await on(ID.dress), set(ID.dress, ID.over2), 'a onepiece takes off the top of layer 0 only (D50)');
  assert.deepEqual(await on(ID.over), set(ID.dress, ID.over), 'and a top of a higher layer goes on over it');
  assert.deepEqual(await on(TOP), set(TOP, ID.over), 'a top of layer 0 takes the dress off');
});

test('an outfit changes the clothes; what is worn with the hair stays, in its state (VRMX-A D47)', { skip: SKIP }, async () => {
  const sword = await (async () => { const b = await core.readBundle(read('full')); return (await closetLib.itemOf(b, FIXTURE_SWORD)).entries && closetLib.copyOut(b, FIXTURE_SWORD); })();
  const clip = await withHair(sword.bytes ?? sword, ID.clip, 'Clip');
  const band = await withHair(await garment('over'), ID.band, 'Band', { slot: 'accessory' });
  const dressing = uuid(50);
  const bytes = await mira({
    closet: [clip, band, await garment('skirt')],
    edit: async (b) => { await closetLib.makeOutfit(b, { id: dressing, name: 'Skirt', items: [TOP, ID.skirt] }); },
  });
  const w = await world(bytes, { latency: 2 });
  w.closet.equip(w.mira, ID.clip, { state: 'stowed' }); w.closet.equip(w.mira, ID.band);
  assert.deepEqual(await worn(w), set(TOP, ID.clip, ID.band));
  w.closet.applyOutfit(w.mira, dressing);
  assert.deepEqual(await worn(w), set(TOP, ID.skirt, ID.clip, ID.band), 'the skirt on, the hair\'s clip and band kept');
  assert.equal(w.closet.wornBy('mira').find((x) => x.id === ID.clip).state, 'stowed');
  assert.ok(w.mira.equipped.has('stowed:sword'), 'and its tags with it');
  // the outfit again: nothing on the body changes, so it lands on this step with no redraw
  const n = w.drawn.length;
  assert.equal(w.closet.applyOutfit(w.mira, dressing).at, w.tree.clock.step);
  assert.deepEqual(await worn(w), set(TOP, ID.skirt, ID.clip, ID.band));
  assert.equal(w.drawn.length, n);
});

test('changes asked for while a redraw is pending add up as the closet adds them up', { skip: SKIP }, async () => {
  const bytes = await mira({
    closet: [await garment('tights'), await garment('skirt')],
    edit: async (b) => { await closetLib.makeOutfit(b, { id: uuid(51), name: 'Skirt, no sword', items: [ID.skirt] }); },
  });
  const w = await world(bytes, { latency: 4 });
  const sword = () => w.closet.wornBy('mira').find((x) => x.id === FIXTURE_SWORD)?.state;
  // two look changes and one to a pinned item, all before the first lands
  w.closet.equip(w.mira, ID.tights); w.closet.equip(w.mira, ID.skirt);
  w.closet.setItemState(w.mira, FIXTURE_SWORD, 'held');
  assert.equal(sword(), 'held', 'the pinned item at once');
  assert.deepEqual(await worn(w), set(TOP, ID.tights, ID.skirt));
  assert.equal(sword(), 'held', 'and still, after the redraws asked for before it');
  // put on and taken off again before it lands
  w.closet.unequip(w.mira, ID.skirt); w.closet.equip(w.mira, ID.skirt); assert.equal(w.closet.unequip(w.mira, ID.skirt), true);
  assert.deepEqual(await worn(w), set(TOP, ID.tights));
  // an outfit that changes the body and takes the sword off: both, on the swap's step
  const { at } = w.closet.applyOutfit(w.mira, uuid(51));
  assert.equal(sword(), 'held');
  assert.deepEqual(await worn(w), [ID.skirt]);
  assert.equal(sword(), undefined);
  assert.ok(!w.mira.equipped.has('held:sword') && w.tree.clock.step >= at);
});

test('a wearable taken this step has its slot, type and layer at once, the ones its closet entry will have', { skip: SKIP }, async () => {
  const w = await world(await mira());
  w.closet.take(w.mira, w.tree.find('sword'));
  const of = (c) => { const e = c.items.find((x) => x.id === SWORD); return e && { slot: e.slot, type: e.type, layer: e.layer ?? 0, withHair: closetLib.goesWithHair(e) }; };
  assert.equal(of(w.closet.closetOf('mira')), undefined, 'the bundle hasn\'t got it yet');
  const now = of(w.closet.closetNow(w.mira));
  await w.tree.settle();
  assert.ok(now);
  assert.deepEqual(now, of(w.closet.closetOf('mira')));
});

test('skin hidden under a garment is back when it comes off at run time, and hidden again when it is put on (VRMX-A D37)', { skip: SKIP }, async () => {
  const bytes = await mira({ closet: [await garment('trousers')], wear: [TOP, ID.trousers] });
  const saved = (await core.readBundle(bytes)).entries.get('avatar.vrm');
  /** the body skin's clear texels, and the items its record names */
  const skin = (vrm) => {
    const { json, bin } = glb.parseGlb(vrm), m = json.materials.find((x) => /Body_\d+_SKIN/.test(x.name));
    const img = json.images[json.textures[m.pbrMetallicRoughness.baseColorTexture.index].source], v = json.bufferViews[img.bufferView];
    const { data } = png.decodePng(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
    let clear = 0; for (let i = 3; i < data.length; i += 4) if (data[i] === 0) clear++;
    return { clear, by: m.extras?.vrmxaHidden?.by ?? [] };
  };
  const bare = skin(spec).clear, dressed = skin(saved);
  assert.ok(dressed.clear > bare && dressed.by.includes(ID.trousers), 'the saved body hides skin under the trousers');
  const w = await world(bytes, { latency: 2 });
  w.closet.unequip(w.mira, ID.trousers); await land(w);
  const off = skin(w.drawn.at(-1));
  assert.ok(off.clear < dressed.clear && !off.by.includes(ID.trousers), 'the swapped-in body has the legs\' skin back');
  w.closet.unequip(w.mira, TOP); await land(w);
  assert.deepEqual(skin(w.drawn.at(-1)), { clear: bare, by: [] }, 'with nothing worn on the body, all of Spec\'s skin shows');
  w.closet.equip(w.mira, TOP); w.closet.equip(w.mira, ID.trousers); await land(w);
  assert.deepEqual(skin(w.drawn.at(-1)), dressed);
});

test('clothes with their own springs and constraints: the same run twice, restored mid-run, and put on at run time (VRMX-W W41)', { skip: SKIP }, async () => {
  const bytes = await mira({ closet: [await garment('swinging'), await garment('tail')], wear: [TOP, ID.swinging, ID.tail] });
  const walk = (w) => (step) => { if (step === 5) w.dev.press('KeyW'); if (step === 70) w.dev.release('KeyW'); if (step === 80) w.dev.press('KeyD'); if (step === 110) w.dev.release('KeyD'); };
  const own = (w) => w.mira.vrm.springBoneManager.joints.size;
  const plain = await world(await mira()), A = await world(bytes), B = await world(bytes);
  assert.ok(A.mira.vrm.nodeConstraintManager.constraints.size > 0 && own(A) > own(plain), 'the body has the garment\'s constraints and springs');
  const springs = () => A.mira.vrm.springBoneManager.getState(), rest = [...springs()];
  assert.equal(compareRuns(recordRun(A.tree, 150, { onStep: walk(A) }), recordRun(B.tree, 150, { onStep: walk(B) })), null);
  assert.notDeepEqual([...springs()], rest, 'and they moved');
  // a snapshot in the middle of the walk, into a fresh world
  const C = await world(bytes), D = await world(bytes);
  recordRun(C.tree, 60, { onStep: walk(C) });
  const snap = captureWorld(C.tree);
  const on = recordRun(C.tree, 90, { onStep: walk(C) });
  restoreWorld(D.tree, snap);
  if (D.tree.clock.step < 70) D.dev.press('KeyW'); // the key C still holds: devices are outside the snapshot
  assert.equal(compareRuns(on, recordRun(D.tree, 90, { onStep: walk(D) })), null, 'restored mid-run');
  // put on during play, over the top, while walking: the swap starts the new springs at rest on its step
  const wardrobe = await mira({ closet: [await garment('swinging')] });
  const dress = (w) => (step) => { walk(w)(step); if (step === 10) w.closet.equip(w.mira, ID.swinging); };
  const E = await world(wardrobe), F = await world(wardrobe);
  const re = await recordRunAsync(E.tree, 120, { onStep: dress(E) });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(compareRuns(re, await recordRunAsync(F.tree, 120, { onStep: dress(F) })), null);
  assert.ok(own(E) > own(plain));
  // and a save of that look into a world that never wore it
  const look = captureWorld(E.tree), G = await world(wardrobe);
  await G.closet.adoptLook(look.services.closet.data);
  restoreWorld(G.tree, look);
  assert.equal(compareRuns(recordRun(E.tree, 60), recordRun(G.tree, 60)), null, 'a save with the swinging skirt on loads');
});

test('the order clothes are worn in is part of the look: a save after one is taken off and put on again loads onto the same bones', { skip: SKIP }, async () => {
  const bytes = await mira({ closet: [await garment('swinging'), await garment('tail')], wear: [ID.swinging, ID.tail] });
  const bones = (w) => { const out = []; w.mira.vrm.scene.traverse((o) => { if (/_swing_/.test(o.name)) out.push(o.name); }); return out; };
  const A = await world(bytes, { latency: 2 }), B = await world(bytes, { latency: 2 }), C = await world(bytes, { latency: 2 });
  const first = captureWorld(A.tree), before = bones(A);
  A.closet.unequip(A.mira, ID.swinging); A.closet.equip(A.mira, ID.swinging); await land(A);
  A.dev.press('KeyW'); A.tree.run(40); A.dev.release('KeyW'); A.tree.run(1);
  assert.notDeepEqual(bones(A), before, 'worn last now, so its bones come last');
  const look = captureWorld(A.tree);
  await B.closet.adoptLook(look.services.closet.data);
  restoreWorld(B.tree, look);
  assert.deepEqual(bones(B), bones(A));
  assert.equal(compareRuns(recordRun(A.tree, 60), recordRun(B.tree, 60)), null);
  assert.throws(() => restoreWorld(C.tree, look), /different look/, 'without the redraw, it is refused, not restored onto other bones');
  assert.throws(() => restoreWorld(A.tree, first), /different look/);
});

test('a closet library without the wearing rules is refused when the service is installed', { skip: SKIP }, () => {
  const { itemsClash, ...older } = closetLib;
  assert.equal(typeof itemsClash, 'function');
  assert.throws(() => installCloset(new SceneTree({ registry: m0Registry(), seed: 1 }), { vrmxaCore: core, closet: older }), /needs vrmx-core's closet with itemsClash/);
});

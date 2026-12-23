// Taking a .vrmxw that lies in the world into a closet (VRMX-I §9, VRMX-W §12.2, CLOSET.md §5.11): its file as it is, one
// copy of an item, the newer revision wins, only for her own base, and what was taken comes back with a save. Skips
// without vrmx-specification and vrmx-core beside this repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureWorld, restoreWorld } from '@vrmxg/snapshot';
import { SPEC, NEEDS, fixture } from '../../item/test/fixtures.mjs';
import { SKIP as NO, spec, sheet, garment, mira, world, land, ID, SWORD, TOP, FIXTURE_SWORD } from './world.mjs';

const SKIP = NO || (SPEC ? false : NEEDS);
const FILE = SKIP ? null : fixture('items/sword-world.vrmxw');
/** The fixture sword with some of its manifest changed (its model too, for telling two revisions apart by their bytes). */
async function sword(change) { const it = await sheet.readItem(FILE); change(it.manifest); return sheet.writeItem(it); }
const revision = (n, name) => sword((m) => { m.revision = n; m.name = name; });
/** A garment by vrmx-core's builder that also has a world form: the sword's model stands in for the folded clothes. */
async function folded(name, over = {}) {
  const it = await sheet.readItem(await garment(name)), s = await sheet.readItem(FILE);
  it.entries.set('world.glb', s.entries.get('world.glb'));
  Object.assign(it.manifest, { world: { file: 'world.glb', type: 'pickup' }, verbs: [{ verb: 'take', prompt: 'Take', reach: 'Reach' }] }, over);
  return sheet.writeItem(it);
}
const take = (w) => { w.mira.placeAt(0, 0, 0.3, 0); w.tree.run(3); w.dev.press('KeyE'); w.tree.step(); w.dev.release('KeyE'); w.tree.step(); };
const entry = (w, id = SWORD) => w.closet.closetOf('mira').items.find((e) => e.id === id);
const inCloset = (w, id = SWORD) => w.closet.bundles.get('mira').entries.get(entry(w, id).file);
const plain = (b) => Buffer.from(b).toString('base64');
const hung = (w) => { const out = []; w.mira.vrm.scene.traverse((o) => { if (o.userData.presentation && o.userData.item) out.push([o.userData.item, o.userData.as]); }); return out.sort(); };

test('the file goes into the closet as it is, and she wears it in the state the take verb names', { skip: SKIP }, async () => {
  const w = await world(await mira(), {});
  take(w);
  await w.tree.settle();
  assert.equal(plain(inCloset(w)), plain(FILE), 'byte for byte, world form and all');
  assert.equal(w.closet.wornBy('mira').find((x) => x.id === SWORD).state, 'held');
  const stowed = await world(await mira(), { sword: await sword((m) => { m.verbs[0].to = 'stowed'; }) });
  take(stowed);
  assert.equal(stowed.closet.wornBy('mira').find((x) => x.id === SWORD).state, 'stowed', 'a take that says stowed puts it on her back');
  const unsaid = await world(await mira(), { sword: await sword((m) => { delete m.verbs[0].to; }) });
  take(unsaid);
  assert.equal(unsaid.closet.wornBy('mira').find((x) => x.id === SWORD).state, 'held', 'one that says nothing: its first state');
});

test('the closet keeps one copy: a newer revision updates it, the same or an older one leaves hers', { skip: SKIP }, async () => {
  const hers = await revision(5, 'Hers');
  for (const [n, name] of [[6, 'Found'], [5, 'Hers'], [4, 'Hers']]) {
    const found = await revision(n, 'Found');
    const w = await world(await mira({ closet: [hers] }), { sword: found });
    take(w);
    assert.equal(w.closet.closetNow(w.mira).items.find((e) => e.id === SWORD).name, name, `revision ${n}: known on the step, before the closet has it`);
    await w.tree.settle();
    assert.equal(w.closet.closetOf('mira').items.filter((e) => e.id === SWORD).length, 1);
    assert.equal(entry(w).name, name, `revision ${n} over 5`);
    assert.equal(plain(inCloset(w)), plain(n > 5 ? found : hers));
    assert.equal(w.closet.wornBy('mira').find((x) => x.id === SWORD).state, 'held', 'put on either way');
    assert.equal(w.tree.find('sword'), null, 'and gone from the world either way');
  }
});

test('a take that names a state only the found copy has puts hers on in its first state (VRMX-I I27)', { skip: SKIP }, async () => {
  const older = await sword((m) => { m.revision = 1; m.states.push({ name: 'sheathed', bone: 'hips' }); m.verbs[0].to = 'sheathed'; });
  const w = await world(await mira({ closet: [await revision(5, 'Hers')] }), { sword: older });
  take(w); await w.tree.settle();
  assert.deepEqual([entry(w).name, w.closet.wornBy('mira').find((x) => x.id === SWORD).state], ['Hers', 'held']);
});

test('an update of a sword she wears, drawn into her body, shows the new one', { skip: SKIP }, async () => {
  const w = await world(await mira({ closet: [await revision(5, 'Hers')], wear: [TOP, SWORD] }), { sword: await revision(6, 'Found') });
  const drawn = () => { const v = []; w.mira.vrm.scene.traverse((o) => { if (o.userData.vrmxaFit?.item === SWORD && o.isMesh) v.push(o.visible); }); return v; };
  assert.ok(drawn().length && drawn().every(Boolean), 'hers is drawn into her body');
  assert.deepEqual(hung(w), []);
  take(w);
  await w.tree.settle();
  assert.ok(drawn().every((v) => !v), 'the old drawing is hidden');
  assert.deepEqual(hung(w), [[SWORD, 'held@6']], 'and the new one hangs in her hand');
});

test('a wearable fitted to another base stays where it lies', { skip: SKIP }, async () => {
  const w = await world(await mira(), { sword: await sword((m) => { m.base.sha256 = 'f'.repeat(64); }) });
  take(w);
  await w.tree.settle();
  assert.ok(w.tree.find('sword'), 'still in the world');
  assert.equal(entry(w), undefined);
  assert.throws(() => w.closet.take(w.mira, w.tree.find('sword')), /is fitted to another base than mira's: it has to be moved onto hers first/);
});

test('a character without a closet takes it into the game\'s inventory, as she takes anything else', { skip: SKIP }, async () => {
  const w = await world(spec, {}); // spec.vrm: a plain body
  assert.equal(w.closet.bundles.size, 0);
  take(w);
  assert.equal(w.tree.find('sword'), null);
  assert.deepEqual(w.tree.services.get('inventory').list('mira').map((e) => [e.name, e.type]), [['Short sword', 'pickup']]);
});

test('clothes found in the world: worn after a redraw, or kept as a spare by a game that can\'t redraw', { skip: SKIP }, async () => {
  const bytes = await folded('trousers');
  const w = await world(await mira(), { sword: bytes });
  take(w);
  assert.equal(w.closet.jobs.length, 1, 'a redraw is under way');
  await land(w);
  assert.ok(w.closet.closetOf('mira').worn.items.includes(ID.trousers));
  const no = await world(await mira(), { sword: bytes, canDraw: false });
  take(no);
  assert.equal(no.closet.jobs.length, 0);
  assert.ok(no.closet.closetNow(no.mira).items.some((e) => e.id === ID.trousers), 'hers on this step');
  await no.tree.settle();
  assert.ok(entry(no, ID.trousers) && !no.closet.closetOf('mira').worn.items.includes(ID.trousers), 'in her closet, not on her');
  assert.equal(no.tree.find('sword'), null);
});

test('what she took comes back with a save, worn or put away, new or an update', { skip: SKIP }, async () => {
  const start = async (opts, sword) => world(await mira(opts), { sword });
  // put away again after taking it: in her closet, not on her
  const A = await start({}, FILE);
  take(A); A.closet.unequip(A.mira, SWORD); await land(A); A.tree.run(2);
  const a = captureWorld(A.tree);
  const B = await start({}, FILE);
  restoreWorld(B.tree, a); await B.tree.settle();
  assert.equal(plain(inCloset(B)), plain(FILE));
  assert.ok(!B.closet.wornBy('mira').some((x) => x.id === SWORD));
  B.closet.equip(B.mira, SWORD); await B.tree.settle();
  assert.deepEqual(hung(B).filter(([id]) => id !== FIXTURE_SWORD), [[SWORD, 'held@2']], 'and she can put it on');
  // an update of clothes she wears: another look, so a fresh world is brought to it first
  const old = await folded('trousers', { revision: 1 }), found = await folded('trousers', { revision: 2, name: 'Found' });
  const C = await start({ closet: [old], wear: [ID.trousers] }, found);
  take(C); await land(C); C.tree.run(2);
  assert.equal(entry(C, ID.trousers).name, 'Found');
  const c = captureWorld(C.tree);
  const D = await start({ closet: [old], wear: [ID.trousers] }, found);
  assert.throws(() => restoreWorld(D.tree, c), /wears a different look/);
  const E = await start({ closet: [old], wear: [ID.trousers] }, found);
  await E.closet.adoptLook(c.services.closet.data);
  restoreWorld(E.tree, c); await E.tree.settle();
  assert.equal(plain(inCloset(E, ID.trousers)), plain(found));
  assert.deepEqual(captureWorld(E.tree).services.closet, c.services.closet);
});

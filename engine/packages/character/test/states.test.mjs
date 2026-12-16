// Expression states on a character (VRMX-A §6.4, AB-A-0386): showState. The specification's fixture character has state
// documents with every form: eye states by name, its own eyes documents, a sculpted mouth, bands and a blush.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installPortableMath } from '@vrmxg/dmath';
import { m0Registry } from '@vrmxg/registry/m0';
import { SceneTree } from '@vrmxg/core';
import { installCharacters } from '../src/index.js';
import { available, read, testAnimations, vrmxaCore } from './fixtures.mjs';

installPortableMath();
const FULL = new URL('../../../../../vrmx-specification/fixtures/characters/full.vrmxa', import.meta.url);
const skip = !(available('core', 'coreAnim', 'full', 'spec') && fs.existsSync(FULL)) && 'needs vrmx-core and vrmx-specification';
const core = skip ? null : await vrmxaCore();
const full = skip ? null : new Uint8Array(fs.readFileSync(FULL));

/** A world with one character. `bytes`: the character's file. */
async function world({ bytes = full, slots = null, pictures = false, two = false } = {}) {
  const tree = new SceneTree({ registry: m0Registry(), seed: 1 });
  const lib = installCharacters(tree, { resolve: () => bytes, vrmxaCore: core, stubTextures: !pictures });
  const anims = await testAnimations(core, { emotes: true });
  if (slots) slots(anims.doc);
  lib.setAnimations('who', anims);
  const doc = { format: 'vrmxs', version: 1, id: 's', assets: [{ id: 'who', type: 'vrmxa', ref: 'who' }], nodes: ['who', ...(two ? ['twin'] : [])].map((id, i) => ({ id, type: 'Character', asset: 'who', transform: { p: [i * 2, 0, 0] } })) };
  await lib.prepare(doc);
  tree.instantiate(doc);
  return { tree, lib, who: tree.find('who') };
}
const steps = (w, n) => { for (let i = 0; i < n; i++) w.tree.step(); };
/** shape name → influence, for every shape the face shows now, but her own 0.2 of one (the fixture's edited face). */
function shapes(who) {
  const out = {};
  who.vrm.scene.traverse((o) => { if (o.isMesh && o.morphTargetInfluences && Object.keys(out).length === 0) for (const [k, i] of Object.entries(o.morphTargetDictionary)) if (Math.abs(o.morphTargetInfluences[i]) > 1e-9) out[k.split('.').pop()] = +o.morphTargetInfluences[i].toFixed(4); });
  if (out.Fcl_EYE_Surprised === 0.2) delete out.Fcl_EYE_Surprised;
  return out;
}
const blush = (who) => { let m; who.vrm.scene.traverse((o) => { if (o.material?.userData?.vrmxaBlush) m = o.material; }); return m?.opacity; };
const hidden = (who) => { const s = new Set(); who.vrm.scene.traverse((o) => { for (const m of [o.material].flat()) if (m && !m.visible) s.add(m.name.replace(/^N00_000_00_/, '').replace(/_00_.*/, '')); }); return [...s]; };
const position = (who, v) => { let a; who.vrm.scene.traverse((o) => { if (o.isMesh && o.geometry.attributes.position.count === 4709) a ??= o.geometry.attributes.position; }); return [a.getX(v), a.getY(v), a.getZ(v)]; };

test('a held state is the mood: its face at its weight, and everything back when it is let go', { skip }, async () => {
  const w = await world(), { who } = w;
  steps(w, 2);
  assert.deepEqual(shapes(who), {});
  assert.equal(blush(who), 0.5);
  assert.deepEqual(who.showState('love', { intensity: 0.5, hold: true }), { state: 'love', intensity: 0.5, voice: { style: 'warm' } });
  steps(w, 1);
  assert.deepEqual(shapes(who), { Fcl_ALL_Joy: 0.3 }, 'happy 0.6, at 0.5');
  assert.ok(Math.abs(blush(who) - 0.65) < 1e-9, 'half way from her own blush to the state\'s');
  assert.deepEqual(hidden(who), [], 'eyes switch above 0.5');
  steps(w, 200);
  assert.deepEqual(shapes(who), { Fcl_ALL_Joy: 0.3 }, 'held');
  who.showState('love', { intensity: 0.6, hold: true }); steps(w, 1);
  assert.deepEqual(hidden(who), ['EyeHighlight'], 'smitten hides the highlight');
  who.showState(); steps(w, 1);
  assert.deepEqual([shapes(who), blush(who), hidden(who)], [{}, 0.5, []]);
});

test('words of the alias table, their intensity and voice; a word nobody knows changes nothing', { skip }, async () => {
  const w = await world(), { who } = w;
  assert.deepEqual(who.showState({ state: 'Annoyed', hold: true }), { state: 'angry', intensity: 0.3, voice: { label: 'angry', style: 'serious' } });
  const before = structuredClone(who.ctrl.mood);
  assert.equal(who.showState('flibbertigibbet', { hold: true }), null);
  assert.deepEqual(who.ctrl.mood, before);
  assert.equal(who.showState('disgusted').voice.label, 'disgusted');
  steps(w, 1);
  assert.equal(who.showState('angry', { intensity: 7, hold: true }).intensity, 1);
});

test('bands, and a mouth state takes the mouth from the face', { skip }, async () => {
  const w = await world(), { who } = w;
  const at = (k) => { who.showState('angry', { intensity: k, hold: true }); steps(w, 1); return shapes(who); };
  assert.deepEqual(at(0.3), { Fcl_ALL_Angry: 0.3 }, 'low: no mouth state');
  assert.deepEqual(at(0.5), { Fcl_ALL_Angry: 0.5 }, 'not above 0.5');
  assert.deepEqual(at(0.6), { Fcl_BRW_Angry: 0.6, Fcl_EYE_Angry: 0.6, Fcl_MTH_Angry: 1, Fcl_MTH_Down: 0.3 }, 'scowl, whole');
  assert.deepEqual(hidden(who), []);
  assert.deepEqual(at(0.9), { Fcl_BRW_Angry: 0.9, Fcl_EYE_Angry: 0.9, Fcl_MTH_Angry: 1, Fcl_MTH_Down: 0.5 }, 'high: its own mouth document');
  assert.deepEqual(hidden(who), ['EyeHighlight'], 'and its own eyes');
});

test('a sculpted mouth moves the vertices it names, and speech takes the mouth back', { skip }, async () => {
  const w = await world(), { who } = w;
  const b = await core.readBundle(full), raw = b.entries.get('appearance/mouth/shapes/b755c593cc68.bin'), v = new DataView(raw.buffer, raw.byteOffset);
  const i = v.getUint32(0, true), d = [4, 8, 12].map((o) => v.getFloat32(o, true)), rest = position(who, i);
  who.showState('confused', { hold: true }); steps(w, 1);
  position(who, i).forEach((x, k) => assert.ok(Math.abs(x - rest[k] - d[k]) < 1e-6));
  assert.ok(!Object.keys(shapes(who)).some((k) => /_MTH_|_ALL_/.test(k)), 'the face leaves the mouth alone');
  who.vrm.expressionManager.setValue('aa', 0.7); steps(w, 1);
  assert.deepEqual(position(who, i), rest);
  assert.ok(!('Fcl_ALL_Neutral' in shapes(who)) && shapes(who).Fcl_BRW_Sorrow > 0, 'and the face stays in that form');
  who.vrm.expressionManager.setValue('aa', 0); steps(w, 1);
  assert.notDeepEqual(position(who, i), rest);
  who.showState(); steps(w, 1);
  assert.deepEqual(position(who, i), rest);
});

test('a moment returns to the mood, plays its slot, and gives way to an emote', { skip }, async () => {
  const w = await world({ slots: (doc) => { const s = doc.sets.find((x) => x.default) ?? doc.sets[0]; s.slots['emote.happy'] = [{ clip: s.slots.idle[0].clip }]; } }), { who } = w;
  who.showState('sad', { intensity: 0.4, hold: true }); steps(w, 2);
  who.showState('happy', { intensity: 1 }); steps(w, 1);
  assert.equal(who.graph.state, 'emote.happy');
  assert.deepEqual(shapes(who), { Fcl_ALL_Joy: 1 });
  const seconds = who.graph.durationOf('emote.happy'); assert.ok(seconds >= 1);
  steps(w, Math.round(seconds * 60) - 2); assert.deepEqual(shapes(who), { Fcl_ALL_Joy: 1 });
  steps(w, 3);
  assert.deepEqual(shapes(who), { Fcl_ALL_Sorrow: 0.4 }, 'back to the mood');
  steps(w, 5); assert.equal(who.graph.state, 'idle');
  who.showState('happy', { seconds: 0.5 }); who.emote({ name: 'angry' }); steps(w, 1);
  assert.deepEqual(shapes(who), { Fcl_ALL_Angry: 1 }, 'an emote is a moment of its own');
  steps(w, 62); assert.deepEqual(shapes(who), { Fcl_ALL_Sorrow: 0.4 });
});

test('it is in the snapshot: restored half way through a moment, the run goes on as it did', { skip }, async () => {
  const play = async (restoreAt) => {
    const w = await world(); let { who } = w;
    who.showState('shy', { hold: true }); steps(w, 10);
    who.showState('furious'); steps(w, 20);
    if (restoreAt) { const s = structuredClone(who.getState()); steps(w, 70); who.showState('scared', { hold: true }); steps(w, 3); who.setState(s); w.tree.clock.step = 30; }
    const out = []; for (let i = 0; i < 60; i++) { steps(w, 1); out.push([shapes(who), blush(who), hidden(who), who.ctrl.feel?.state ?? null]); }
    return out;
  };
  const a = await play(false);
  assert.deepEqual(await play(true), a);
  assert.deepEqual([a[0][3], a.at(-1)[3]], ['angry', null], 'the moment ended in between');
});

test("an eye state's shape adds to the character's own weight of it, and gives that back", { skip }, async () => {
  const b = await core.readBundle(full), eyes = b.docs.eyes;
  eyes.states.find((s) => s.name === 'smitten').morphs = { EYE_Surprised: 0.5 };
  await core.setDocument(b, 'eyes', eyes);
  const w = await world({ bytes: await core.writeBundle(b) }), { who } = w;
  who.showState('love', { intensity: 0.6, hold: true }); steps(w, 1);
  assert.equal(shapes(who).Fcl_EYE_Surprised, 0.7);
  who.showState(); steps(w, 1);
  let own; who.vrm.scene.traverse((o) => { if (o.morphTargetDictionary?.Fcl_EYE_Surprised !== undefined) own = o.morphTargetInfluences[o.morphTargetDictionary.Fcl_EYE_Surprised]; });
  assert.equal(own, 0.2);
});

test('a character that never shows a state has the state it had', { skip }, async () => {
  const w = await world(), { who } = w; steps(w, 3);
  assert.deepEqual(Object.keys(who.ctrl).filter((k) => /mood|feel/.test(k)), []);
  who.showState('happy', { hold: true }); steps(w, 1);
  assert.deepEqual(Object.keys(who.getState().expressions).filter((k) => k.startsWith('vrmxg')), []);
});

test('two characters of one file: a state on one leaves the other as it was', { skip }, async () => {
  const w = await world({ two: true }), { who } = w, twin = w.tree.find('twin');
  const b = await core.readBundle(full), raw = b.entries.get('appearance/mouth/shapes/b755c593cc68.bin'), v = new DataView(raw.buffer, raw.byteOffset).getUint32(0, true);
  steps(w, 2);
  const own = position(who, v), rest = [position(twin, v), shapes(twin), blush(twin), hidden(twin)];
  who.showState('confused', { hold: true }); steps(w, 1);
  assert.notDeepEqual(position(who, v), own);
  assert.deepEqual([position(twin, v), shapes(twin), blush(twin), hidden(twin)], rest);
  who.showState('love', { intensity: 1, hold: true }); steps(w, 1);
  assert.deepEqual([position(twin, v), shapes(twin), blush(twin), hidden(twin)], rest);
  twin.showState('confused', { hold: true }); steps(w, 1);
  assert.deepEqual(position(who, v), own);
  assert.notDeepEqual(position(twin, v), rest[0]);
});

test('it survives a body swap', { skip }, async () => {
  const w = await world(), { who } = w;
  who.showState('angry', { intensity: 0.9, hold: true }); steps(w, 2);
  const was = [shapes(who), hidden(who)], old = who.vrm;
  who.swapVRM({ vrm: await w.lib.parseBody((await core.readBundle(full)).entries.get('avatar.vrm')), clips: who.clips }); steps(w, 1);
  assert.notEqual(who.vrm, old);
  assert.deepEqual([shapes(who), hidden(who)], was);
});

test('a plain VRM, without the custom expressions, shows the faces of §6.4\'s table', { skip }, async () => {
  const w = await world({ bytes: read('spec') }), { who } = w;
  const at = (word, k) => { who.showState(word, { intensity: k, hold: true }); steps(w, 1); return shapes(who); };
  assert.deepEqual(at('love', 1), { Fcl_ALL_Joy: 0.6 });
  assert.deepEqual(at('scared', 0.5), { Fcl_ALL_Sorrow: 0.15, Fcl_ALL_Surprised: 0.35 });
  assert.deepEqual(at('confused', 1), { Fcl_ALL_Neutral: 1, Fcl_BRW_Sorrow: 0.5, Fcl_MTH_Small: 0.3 });
});

test('a sequence keys a state the VRM has no expression for: the table\'s face, kept by a snapshot', { skip }, async () => {
  const w = await world({ bytes: read('spec') }), { who } = w;
  who.setExpression('love', 0.5); steps(w, 1);
  assert.deepEqual(shapes(who), { Fcl_ALL_Joy: 0.3 });
  const s = structuredClone(who.getState()), w2 = await world({ bytes: read('spec') });
  w2.who.setState(s); steps(w2, 1);
  assert.deepEqual(shapes(w2.who), { Fcl_ALL_Joy: 0.3 });
  who.setExpression('love', 0); steps(w, 1);
  assert.deepEqual(shapes(who), {});
  who.setExpression('nonsense', 1); steps(w, 1);
  assert.deepEqual(shapes(who), {});
});

test('a line said while a state shows carries the state\'s voice', { skip }, async () => {
  const w = await world(), { who } = w, said = [], get = w.tree.services.get.bind(w.tree.services);
  w.tree.services.get = (k) => (k === 'voice' ? { say: (_, l) => said.push(l), speaking: () => false } : get(k));
  who.say({ text: 'One.' });
  who.showState('disgusted'); who.say({ text: 'Two.' });
  who.showState(); who.say({ text: 'Three.' });
  assert.ok(!('style' in said[0]) && !('style' in said[2]));
  assert.equal(said[1].style.label, 'disgusted');
});

test('an older avatar.vrm, its blush painted into the skin: a state still raises it', { skip }, async () => {
  const b = await core.readBundle(read('full'));
  await core.states.setState(b, 'love', { state: 'love', blush: 0.8 });
  const e = structuredClone(b.docs.edits); e.face.colors = { ...e.face.colors, cheek: [1, 0.6, 0.7] }; e.face.shapes = { ...e.face.shapes, blush: 0.5 };
  await core.setDocument(b, 'edits', e);
  const w = await world({ bytes: await core.writeBundle(b) }), { who } = w;
  steps(w, 1);
  assert.equal(blush(who), 0, 'nothing over the painted one');
  who.showState('love', { intensity: 1, hold: true }); steps(w, 1);
  assert.ok(Math.abs(blush(who) - 0.6) < 1e-6, `${blush(who)}: 0.5 in the skin and 0.6 over it make 0.8`);
  who.showState(); steps(w, 1); assert.equal(blush(who), 0);
});

test('without vrmx-core\'s states it says what is missing', { skip }, async () => {
  const w = await world(); w.lib.vrmxaCore = { ...core, states: undefined };
  assert.throws(() => w.who.showState('happy'), /states and layers/);
});

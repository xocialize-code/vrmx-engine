// How the hand closes on what is held (VRMX-W §8.2, AB-A-0415): the fingers an item names take its rotations over any
// animation, while it is worn in a state that has them, and open when it is stowed or taken off. With the
// specification's fixture (held-grip.vrmxw) and a sword for either hand from VRMX Studio's 3D Builder (fixtures/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Quaternion, Vector3 } from 'three';
import { gripOf, gripsOf } from '@vrmxg/character';
import { captureWorld, restoreWorld, recordRun, compareRuns } from '@vrmxg/snapshot';
import { SKIP, FIXTURE_SWORD, uuid, core, closetLib, sheet, spec, anims, mira, world } from './world.mjs';

const GRIP = path.join(import.meta.dirname, '../../../../../vrmx-specification/fixtures/items/held-grip.vrmxw');
const skip = SKIP || (!fs.existsSync(GRIP) && 'needs vrmx-specification\'s held-grip.vrmxw');
const item = skip ? null : await sheet.readItem(new Uint8Array(fs.readFileSync(GRIP)));
const HELD = item?.manifest.id, fingers = item?.manifest.attach.fingers;
const bytesOf = (over = {}) => { const it = { ...item, manifest: { ...structuredClone(item.manifest), ...over } }; return sheet.writeItem(it); };
const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
const PARTS = { Thumb: ['Metacarpal', 'Proximal', 'Distal'] };
const hand = (side) => FINGERS.flatMap((f) => (PARTS[f] ?? ['Proximal', 'Intermediate', 'Distal']).map((p) => `${side}${f}${p}`));
const bone = (w, name) => w.mira.vrm.humanoid.getNormalizedBoneNode(name).quaternion.toArray();
const open = (w, side = 'right') => hand(side).every((b) => bone(w, b).every((v, i) => v === [0, 0, 0, 1][i]));
const closed = (w, want = fingers) => Object.entries(want).every(([b, q]) => bone(w, b).every((v, i) => v === q[i]));
const steps = (w, n) => { for (let i = 0; i < n; i++) w.tree.step(); };
const withItems = (...list) => mira({ edit: async (b) => { await closetLib.takeOff(b, FIXTURE_SWORD, { redraw: false }); for (const x of list) { if (closetLib.closetOf(b).items.some((e) => e.id === x.id)) await closetLib.removeItem(b, x.id, { redraw: false }); await closetLib.addItem(b, x.bytes, { spec }); } } });

test('the rule: a state\'s own fingers, else attach\'s while it stays on the same bone; a garment has none', { skip }, () => {
  const a = { rightIndexProximal: [0, 0, 0.6, 0.8] }, own = { rightIndexProximal: [0, 0, 0, 1] };
  const m = { kind: 'pin', attach: { bone: 'rightHand', fingers: a }, states: [{ name: 'held' }, { name: 'loose', fingers: own }, { name: 'stowed', bone: 'chest' }, { name: 'back', bone: 'chest', fingers: own }] };
  assert.deepEqual([null, 'held', 'loose', 'stowed', 'back', 'unknown'].map((s) => gripOf(m, s)), [a, a, own, null, own, a]);
  assert.equal(gripOf({ ...m, kind: 'worn' }, 'held'), null);
  assert.equal(gripOf({ kind: 'pin', attach: { bone: 'rightHand' } }), null, 'an item that says nothing leaves the hand alone');
  const two = gripsOf([{ id: 'a', state: null, manifest: m }, { id: 'b', state: 'loose', manifest: m }]);
  assert.deepEqual([...two], [['rightIndexProximal', { q: own.rightIndexProximal, item: 'b' }]], 'the later worn item wins a bone');
  assert.equal(gripsOf([{ id: 'a', state: null, manifest: { kind: 'pin', attach: { bone: 'rightHand', fingers: { rightUpperArm: [0, 0, 0, 1], rightIndexDistal: [0, 1] } } } }]).size, 0, 'only finger bones, each with a turn');
});

test('the hand closes on an item worn from the start, over the walk, and opens when it is stowed or taken off', { skip }, async () => {
  const w = await world(await withItems({ id: HELD, bytes: await bytesOf() }));
  assert.ok(open(w));
  w.closet.equip(w.mira, HELD); steps(w, 1);
  assert.ok(closed(w), 'on the step it is put on');
  assert.ok(open(w, 'left') && hand('right').filter((b) => !fingers[b]).every((b) => bone(w, b)[3] === 1), 'the fingers it doesn\'t name are the animation\'s');
  const arm = bone(w, 'rightUpperArm');
  w.dev.press('KeyW'); steps(w, 40);
  assert.ok(closed(w)); assert.notDeepEqual(bone(w, 'rightUpperArm'), arm, 'while the arm swings');
  w.closet.setItemState(w.mira, HELD, 'stowed'); steps(w, 1);
  assert.ok(open(w), 'stowed on the back');
  w.closet.setItemState(w.mira, HELD, 'held'); steps(w, 1);
  assert.ok(closed(w));
  w.closet.unequip(w.mira, HELD); steps(w, 1);
  assert.ok(open(w), 'taken off'); assert.ok(!('grip' in w.mira.getState().ctrl), 'and nothing of it left in the state');
  // saved holding it: closed before the first step (an editor's still view), and nothing to do with the closet service
  const b = await core.readBundle(await withItems({ id: HELD, bytes: await bytesOf() }));
  await closetLib.putOn(b, HELD, { redraw: false });
  assert.ok(closed(await world(await core.writeBundle(b))));
});

test('held with a sword the 3D Builder fitted to her: the finger tips come round the grip, in either hand', { skip }, async () => {
  for (const side of ['right', 'left']) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, `fixtures/sword-${side}.vrmxw`))), made = { manifest: JSON.parse(new TextDecoder().decode(core.readZip(bytes).find((e) => e.name === 'vrmxw.json').data)) };
    const w = await world(await withItems({ id: made.manifest.id, bytes }));
    const h = w.mira.vrm.humanoid, at = (b) => h.getRawBoneNode(b).getWorldPosition(new Vector3());
    const reach = () => { w.mira.object3d.updateWorldMatrix(true, true); return ['Index', 'Middle', 'Ring', 'Little'].map((f) => at(`${side}${f}Distal`).distanceTo(at(`${side}Hand`))); };
    steps(w, 1); const flat = reach();
    w.closet.equip(w.mira, made.manifest.id); steps(w, 1);
    assert.ok(closed(w, made.manifest.attach.fingers), side);
    assert.ok(Object.keys(made.manifest.attach.fingers).every((b) => b.startsWith(side)));
    // towards the palm, not the back of the hand: below the knuckles' plane (a T-posed palm faces down)
    const shut = reach();
    assert.ok(shut.every((d, i) => d < flat[i] * 0.95), `${side}: the tips come back towards the wrist (${flat.map((v) => v.toFixed(3))} → ${shut.map((v) => v.toFixed(3))})`);
    const normal = new Vector3(0, -1, 0).applyQuaternion(h.getNormalizedBoneNode(`${side}Hand`).getWorldQuaternion(new Quaternion()));
    for (const f of ['Index', 'Middle', 'Ring', 'Little']) assert.ok(at(`${side}${f}Distal`).sub(at(`${side}${f}Proximal`)).dot(normal) > 0.01, `${side}${f} bends to the palm's side`);
  }
});

test('two items naming one finger: the later worn wins, and the other has it back when that comes off', { skip }, async () => {
  const half = [0, 0, Math.sin(0.2), Math.cos(0.2)], B = uuid(21);
  const second = await bytesOf({ id: B, name: 'Ring', attach: { bone: 'rightHand', fingers: { rightIndexProximal: half } }, states: [] });
  const w = await world(await withItems({ id: HELD, bytes: await bytesOf() }, { id: B, bytes: second }));
  w.closet.equip(w.mira, HELD); w.closet.equip(w.mira, B); steps(w, 1);
  assert.ok(closed(w, { ...fingers, rightIndexProximal: half }));
  w.closet.unequip(w.mira, B); steps(w, 1);
  assert.ok(closed(w));
});

test('a clip the item brought itself wins for the fingers it moves; another clip doesn\'t', { skip }, async () => {
  const frames = 2, trig = [0, 0, Math.sin(0.1), Math.cos(0.1)], flat = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]);
  const clip = core.writeVrma({ name: 'Trigger', fps: 30, frames, rest: { hips: [0, 0.95, 0], spine: [0, 0.1, 0], chest: [0, 0.12, 0], rightUpperArm: [-0.15, 0.2, 0], rightLowerArm: [-0.25, 0, 0], rightHand: [-0.25, 0, 0], rightIndexProximal: [-0.08, 0, 0] }, restHips: [0, 0.95, 0], bones: { spine: flat, rightIndexProximal: new Float32Array([...trig, ...trig]) }, hips: new Float32Array([0, 0.95, 0, 0, 0.95, 0]), expressions: {}, custom: new Set(), lookAt: null, lookAtOffset: null, extras: {} });
  const sha = await core.sha256(clip);
  const play = async (from) => {
    const animations = { doc: structuredClone(anims.doc), clips: new Map([...anims.clips, [sha, clip]]) };
    animations.doc.clips.push({ sha256: sha, file: 'animations/clips/trigger.vrma', name: 'Trigger', duration: 1 / 30, loops: true, rootMotion: 'inPlace', tracks: ['humanoid'], licence: 'CC0' });
    animations.doc.sets.push({ id: 'own', name: 'Own', priority: 50, requires: ['weapon:sword'], from, slots: { idle: [{ clip: sha }] } });
    const w = await world(await withItems({ id: HELD, bytes: await bytesOf() }), { animations });
    steps(w, 5); w.closet.equip(w.mira, HELD); steps(w, 1);
    return w;
  };
  const own = await play(HELD);
  steps(own, 60);
  const i = bone(own, 'rightIndexProximal');
  assert.ok(i.every((v, k) => Math.abs(v - trig[k]) < 1e-5), `its own clip pulls the trigger (${i})`);
  assert.ok(closed(own, { ...fingers, rightIndexProximal: i }), 'and the other fingers hold on');
  const other = await play('project');
  steps(other, 60);
  assert.ok(closed(other), 'a clip that isn\'t the item\'s gives way to the grip');
  // let go: the finger is the clip's again in both
  other.closet.unequip(other.mira, HELD); steps(other, 60);
  assert.ok(open(other));
});

test('the grip replays, restores mid-run, and comes through a knockdown', { skip }, async () => {
  const bytes = await withItems({ id: HELD, bytes: await bytesOf() });
  const script = (w) => (step) => {
    if (step === 5) w.closet.equip(w.mira, HELD);
    if (step === 10) w.dev.press('KeyW');
    if (step === 70) w.closet.setItemState(w.mira, HELD, 'stowed');
    if (step === 90) w.closet.setItemState(w.mira, HELD, 'held');
  };
  const A = await world(bytes), B = await world(bytes);
  assert.equal(compareRuns(recordRun(A.tree, 130, { onStep: script(A) }), recordRun(B.tree, 130, { onStep: script(B) })), null);
  const C = await world(bytes), D = await world(bytes);
  recordRun(C.tree, 60, { onStep: script(C) });
  const snap = captureWorld(C.tree), on = recordRun(C.tree, 70, { onStep: script(C) });
  restoreWorld(D.tree, snap); D.dev.press('KeyW');
  assert.equal(compareRuns(on, recordRun(D.tree, 70, { onStep: script(D) })), null, 'restored holding it');
  assert.ok(closed(D));
  // let go while lying down, then up again: the hand is open all the way
  const E = await world(bytes);
  E.closet.equip(E.mira, HELD); steps(E, 5);
  E.mira.knockDown({ impulse: [0, 0, -60] }); steps(E, 30);
  assert.ok(E.mira.ragdoll && closed(E), 'she keeps hold of it falling');
  E.closet.unequip(E.mira, HELD); steps(E, 1);
  assert.ok(open(E));
  for (let i = 0; i < 900 && E.mira.ragdoll; i++) E.tree.step();
  steps(E, 5);
  assert.ok(!E.mira.ragdoll && open(E));
});

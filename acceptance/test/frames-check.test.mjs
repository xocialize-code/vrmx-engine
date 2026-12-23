// The matrix's frames check, the parts that need no GPU: the view must still draw after a still (AB-L-0435), and a rerun
// keeps images of a few film frames however many differ (apps/playground/src/frames-rules.js, scripts/frames-verdicts.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shownAndHidden, changedShare, capKept, framesToKeep, KEEP_MAX } from '../../apps/playground/src/frames-rules.js';
import { verdicts } from '../../apps/playground/scripts/frames-verdicts.mjs';
import { classifyLoad, classifyRerun, EXACTNESS_VERDICTS } from '../classify.mjs';

/** A view 2 × 2 pixels large: a grey background, its scene over three of them. `lost`: draws miss the canvas, which keeps `canvas`. */
function fakeView({ lost = false, canvas = [0, 0, 0, 0] } = {}) {
  const px = (v) => (v ? [v, v, v, 255] : [0, 0, 0, 0]), log = [];
  const view = {
    log, canvas, scene: { visible: true },
    advanceNodeFrame() { log.push('advance'); },
    render() { log.push(this.scene.visible ? 'shown' : 'hidden'); if (!lost) this.canvas = this.scene.visible ? [90, 40, 10, 200] : [200, 200, 200, 200]; },
    read: () => { log.push('read'); return Uint8ClampedArray.from(view.canvas.flatMap(px)); },
  };
  return view;
}
const changed = (view) => { const { shown, hidden } = shownAndHidden(view, view.read); return changedShare(shown, hidden); };

test('a view that draws changes when its scene is hidden; one whose draws miss the canvas, frozen or blank, does not', () => {
  assert.equal(changed(fakeView()), 0.75);
  assert.equal(changed(fakeView({ lost: true, canvas: [90, 40, 10, 200] })), 0, 'frozen on an old picture (r188)');
  assert.equal(changed(fakeView({ lost: true })), 0, 'blank (r187)');
});

test('each draw is a frame of its own, read before anything else can draw, and the scene is shown again after', () => {
  const view = fakeView();
  shownAndHidden(view, view.read);
  assert.deepEqual(view.log, ['advance', 'shown', 'read', 'advance', 'hidden', 'read']);
  assert.equal(view.scene.visible, true);
  assert.throws(() => shownAndHidden(view, () => { if (!view.scene.visible) throw new Error('lost'); }), /lost/);
  assert.equal(view.scene.visible, true, 'also after a read that threw');
});

test('changedShare counts pixels, not bytes, alpha included; another size is all of it', () => {
  const a = Uint8ClampedArray.from([1, 2, 3, 255, 4, 5, 6, 255]);
  assert.equal(changedShare(a, a), 0);
  assert.equal(changedShare(a, Uint8ClampedArray.from([9, 9, 9, 255, 4, 5, 6, 255])), 0.5);
  assert.equal(changedShare(a, Uint8ClampedArray.from([1, 2, 3, 255, 4, 5, 6, 0])), 0.5);
  assert.equal(changedShare(a, a.subarray(0, 4)), 1);
});

const still = { repeats: true, differ: 0, opaque: 100, pixels: 100, upsideDownWouldDiffer: 50, viewFollows: true, viewChanged: 0.97, viewContent: 1 };
const draws = (s) => verdicts({ backend: 'webgpu', still: s }).viewDrawsAfterStill;

test('viewDrawsAfterStill: the size alone is not enough', () => {
  assert.equal(draws(still), true);
  const frozen = { ...still, viewChanged: 0 };
  assert.equal(draws(frozen), false);
  assert.equal(verdicts({ backend: 'webgpu', still: frozen }).stillMatchesCanvas, true, 'what the check said before: the still and the size are right');
  assert.equal(draws({ ...still, viewContent: 0 }), false, 'hidden draws, shown is blank');
  const { viewChanged, viewContent, ...before } = still;
  assert.equal(draws(before), false, 'a result without the measurement proves nothing');
  assert.equal(draws(undefined), false);
});

test('a view that stopped drawing is a failure whatever the rerun and the GPU load, never AB-T-0589', () => {
  assert.ok(!EXACTNESS_VERDICTS.has('viewDrawsAfterStill'));
  const failed = { verdicts: { noErrors: true, viewDrawsAfterStill: false }, match: true, loaded: true };
  assert.equal(classifyLoad(failed).kind, 'broken');
  assert.equal(classifyRerun(failed, { verdicts: { noErrors: true, viewDrawsAfterStill: true }, match: true }).outcome, 'failure');
});

/** What filmExport's `odd` holds when the given frames differ in both exports: an image of the first four per export. */
const oddIn = (frames) => ['first', 'second'].flatMap((which) => frames.map((frame, i) => ({ export: which, frame, ...(i < 4 ? { png: 'data:' } : {}) })));
const upTo = (n) => Array.from({ length: n }, (_, i) => i);

test('every film frame differs (a three upgrade): the rerun keeps the frames there are images of, and counts the rest', () => {
  assert.deepEqual(framesToKeep(oddIn(upTo(1080)), []), { keep: [0, 1, 2, 3], leftOut: 1076 });
});

test('a few odd frames, as AB-T-0589 gives them: all kept, none left out', () => {
  assert.deepEqual(framesToKeep([{ export: 'second', frame: 656, png: 'data:' }], [656]), { keep: [656], leftOut: 0 });
  assert.deepEqual(framesToKeep([], [12, 40]), { keep: [12, 40], leftOut: 0 }, 'unpinned: only where the two exports disagree');
  assert.deepEqual(framesToKeep([], []), { keep: [], leftOut: 0 });
});

test('the exports odd in different frames: never more than KEEP_MAX, those with an image first', () => {
  const odd = [...oddIn(upTo(6)).slice(0, 6), ...oddIn(upTo(6).map((k) => k + 100)).slice(6)];
  const { keep, leftOut } = framesToKeep(odd, [4, 5, 104]);
  assert.deepEqual(keep, [0, 1, 2, 3, 100, 101, 102, 103]);
  assert.equal(keep.length, KEEP_MAX);
  assert.equal(leftOut, 4);
});

test('the page caps what it is asked to keep too, each frame once', () => {
  assert.deepEqual(capKept(upTo(1080)), { keep: upTo(KEEP_MAX), leftOut: 1080 - KEEP_MAX });
  assert.deepEqual(capKept([7, 7, 3]), { keep: [7, 3], leftOut: 0 });
  assert.deepEqual(capKept([]), { keep: [], leftOut: 0 });
});

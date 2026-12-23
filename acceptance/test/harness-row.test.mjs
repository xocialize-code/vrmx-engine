// A WKWebView load as the matrix reads it from the harness's row: when the result is lost, the reason must come through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFromRow } from '../harness-row.mjs';
import { verdicts } from '../../apps/playground/scripts/frames-verdicts.mjs';

test('a whole row comes through as it is, with no error added', () => {
  const row = { case: 'mode=frames', origin: 'scheme', timedOut: false, result: { backend: 'webgpu' }, errors: [], warnings: ['w'], ua: 'UA', timerRes: 1, png: 'x.png' };
  assert.deepEqual(loadFromRow(row), { result: { backend: 'webgpu' }, errors: [], warnings: ['w'], timedOut: false, ua: 'UA', timerRes: 1 });
  assert.deepEqual(loadFromRow({ ...row, errors: ['page: a'] }).errors, ['page: a']);
});

test('reading the result threw: the row has nothing else, and the load says why', () => {
  const load = loadFromRow({ case: 'mode=frames', origin: 'scheme', timedOut: false, jsError: 'A JavaScript exception occurred' });
  assert.equal(load.result, null);
  assert.deepEqual(load.errors, ["runner: the result couldn't be read: A JavaScript exception occurred"]);
  assert.equal(verdicts({ errors: load.errors }).noErrors, false);
});

test('the page failed or its process ended: said first, before what the page logged itself', () => {
  const load = loadFromRow({ timedOut: true, navError: 'web content process terminated', jsError: 'gone', result: null, errors: ['1', '2', '3', '4', '5'] });
  assert.deepEqual(load.errors.slice(0, 3), ['runner: the page failed: web content process terminated', "runner: the result couldn't be read: gone", '1']);
  assert.equal(load.timedOut, true);
});

test('a navigation that failed beside a whole result is a warning: no verdict changes', () => {
  const load = loadFromRow({ timedOut: false, navError: 'cancelled', result: { backend: 'webgpu' }, errors: [], warnings: ['w'] });
  assert.deepEqual(load.errors, []);
  assert.deepEqual(load.warnings, ['runner: the page failed: cancelled', 'w']);
  assert.deepEqual(loadFromRow({ timedOut: false, navError: 'cancelled', result: null }).errors, ['runner: the page failed: cancelled']);
});

test('no row at all: the harness wrote no result', () => {
  assert.deepEqual(loadFromRow(undefined), { result: null, errors: ['runner: the harness wrote no result'], warnings: [], timedOut: false, ua: null });
});

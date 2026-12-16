// The alias table in parentheticals (VRMX-A §6.4, AB-A-0386).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { feelingsIn, PAREN_WORDS } from '../src/index.js';
import { STATE_WORDS } from '../src/state-words.js';
import { stateWords } from '../scripts/state-words.mjs';

const CORE = new URL('../../../../../vrmx-core/src/states/index.js', import.meta.url);

test('the words are vrmx-core\'s table (run scripts/state-words.mjs when this fails)', { skip: !fs.existsSync(CORE) && 'needs vrmx-core' }, async () => {
  assert.deepEqual({ ...STATE_WORDS }, await stateWords());
});

test('a parenthetical\'s words: those it always had keep their face; the table\'s others are a state at an intensity', () => {
  for (const [w, name] of Object.entries(PAREN_WORDS.expression)) assert.deepEqual(feelingsIn(w), [{ name }], w);
  assert.deepEqual(feelingsIn('furious'), [{ name: 'angry', weight: 1 }]);
  assert.deepEqual(feelingsIn('Shy, smiling'), [{ name: 'love', weight: 0.4 }, { name: 'happy' }]);
  assert.deepEqual(feelingsIn('in love'), [{ name: 'love', weight: 0.8 }]);
  assert.deepEqual(feelingsIn('puzzled and worried'), [{ name: 'confused', weight: 0.5 }, { name: 'scared', weight: 0.3 }]);
  for (const none of ['puts the cup down', 'a surprise for her', 'bored', 'to Hana', 'beat', 'constructor', '']) assert.deepEqual(feelingsIn(none), [], none);
});

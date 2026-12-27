// game.json's "cloth" (live cloth, @vrmxg/cloth): read, kept in the manifest, and refused when it's something else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkGame } from '../src/index.js';

const game = { format: 'vrmxg-game', version: 1, id: 'cafe', entry: 'cafe.vrmxs' };

test('a game says how skirts and dresses move', () => {
  assert.equal(checkGame({ ...game, cloth: 'live' }).cloth, 'live');
  assert.equal(checkGame({ ...game, cloth: 'springs' }).cloth, 'springs');
  assert.equal('cloth' in checkGame(game), false, 'a game that says nothing keeps the manifest it had');
  assert.throws(() => checkGame({ ...game, cloth: true }), /"cloth" is "live" or "springs"/);
});

// What of the clothes a character wears moves as cloth, found from the finished meshes alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from './clothes.mjs';

const skip = W.SKIP;
const SKIRT = 50, DRESS = 51, TROUSERS = 52, TAIL = 53, APRON = 54, TOP = 56, TIGHTS = 57, SOCKS = 58;
const items = (w) => w.cloth.moving.get('mira')?.cloth.items ?? [];

test('what hangs as cloth: a dress, a skirt with what lies on it; not trousers, tights, socks, a tail', { skip }, async () => {
  const moved = async (...worn) => { const w = await W.world(await W.wearing(...worn)); w.tree.run(2); return items(w).map((id) => Number(id.slice(-2))); };
  assert.deepEqual(await moved(['dress', DRESS]), [DRESS]);
  assert.deepEqual(await moved(['skirt', SKIRT], ['cattail', TAIL]), [SKIRT], 'a tail stays on its own bones');
  assert.deepEqual(await moved(['dress', DRESS], ['apron', APRON]), [DRESS, APRON], 'an apron goes with the dress under it');
  assert.deepEqual(await moved(['tshirt', TOP], ['pants', TROUSERS]), []);
  assert.deepEqual(await moved(['tshirt', TOP], ['leggings', TIGHTS], ['socks', SOCKS]), []);
  assert.deepEqual(await moved(['leggings', TIGHTS], ['skirt', SKIRT]), [SKIRT], 'tights stay on her legs under a skirt');
});

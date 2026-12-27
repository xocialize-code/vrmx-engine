// @vrmxg/cloth: skirts and dresses that move as cloth. A net of 240 anchors is worked out from the finished mesh while a
// body loads, and a small WebAssembly solver moves it on her skin in each step; the garment follows the anchors like
// bones. Nothing in a file changes, and springs stay the fallback. Inside the determinism boundary.
import { ClothService } from './service.js';

export { ClothService, wantsCloth } from './service.js';
export { LiveCloth, planCloth, itemOf } from './wear.js';
export { fabricOf } from './tube.js';

/**
 * Give a SceneTree live cloth: adds the "cloth" service, after the characters and before `library.prepare(doc)` (it works
 * out each body's cloth while it loads). Only for a scene that wants it (`wantsCloth`), or its hashes change.
 * @param {import('@vrmxg/core').SceneTree} tree
 * @param {{ game?: string | null }} [opts] game: what the game says (game.json "cloth"): 'live' or 'springs'
 * @returns {ClothService}
 */
export function installCloth(tree, opts = {}) {
  const library = /** @type {any} */ (tree.services.get('characters'));
  if (!library) throw new Error('installCloth: install the characters first');
  const service = new ClothService(tree, opts);
  library.onBody.push((vrm, id, props) => service.body(vrm, id, props));
  return tree.addService('cloth', service);
}

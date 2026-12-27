// Live cloth (@vrmxg/cloth) in the sample cafe: Mira in a T-shirt, tights and a skirt that VRMX Core's outfit builder
// makes while the page loads (nothing is committed), the skirt moving as cloth. `?skirt` in the playground plays it
// (`?skirt=springs`: the same clothes on their own bones, to compare). `?mode=cloth` is the check: she walks, walks in slow
// motion, is knocked down and gets up, and the world is hashed on every step. Node runs it directly
// (acceptance/cloth/cloth.mjs), browsers through the page; the runner compares the runs. Besides the hashes:
//   - the same run twice is the same;
//   - everything but the cloth is as in a world where the skirt isn't cloth, on every step;
//   - a world saved in mid-walk (in slow motion) and restored goes on as the unbroken run did, on every step;
//   - the cloth moves, and stays with her.
import { captureWorld, restoreWorld, worldHashes, hashValue, packRun, compareRuns } from '@vrmxg/snapshot';
import { buildWorld, loadSample } from './world.js';

export const CLOTH_STEPS = 480;
export const CLOTH_SNAP_AT = 170;
/** What happens on which step (before that step runs). */
export const CLOTH_SCRIPT = [
  [140, (/** @type {any} */ mira) => { mira.timeScale = 0.5; }],
  [200, (/** @type {any} */ mira) => { mira.timeScale = 1; }],
  [240, (/** @type {any} */ mira) => { mira.knockDown({ impulse: [0, 0, 60], getUp: true }); }],
];
const move = (/** @type {number} */ step) => (step >= 20 && step < 240 ? (step < 100 ? [0.8, -1] : [-0.6, -1]) : [0, 0]);

const CLOTHES = [
  ['skirt', '5c1a7e00-0000-4000-8000-000000000001', { base: '#3a3f58' }],
  ['leggings', '5c1a7e00-0000-4000-8000-000000000002', { base: '#23252f' }],
  ['tshirt', '5c1a7e00-0000-4000-8000-000000000003', { base: '#f1ebdd' }],
];

/**
 * A loaded sample with Mira dressed in the clothes above. Hana's bundle is Spec with nothing on: the body they are cut for.
 * @param {Awaited<ReturnType<typeof loadSample>>} S @param {(ref: string) => Promise<Uint8Array>} bytes
 * @param {{ vrmxaCore: any, closet: any, outfit: any }} core vrmx-core, its ./closet and its ./outfit
 */
export async function withSkirt(S, bytes, { vrmxaCore, closet, outfit }) {
  const spec = (await vrmxaCore.readBundle(await bytes('characters/hana.vrmxa'))).entries.get('avatar.vrm');
  const mira = await vrmxaCore.readBundle(await bytes('characters/mira.vrmxa'));
  for (const id of closet.closetOf(mira).worn.items) await closet.takeOff(mira, id);
  for (const [preset, id, colors] of CLOTHES) {
    const recipe = outfit.newRecipe(preset);
    Object.assign(recipe.look.colors, colors);
    const item = await outfit.outfitItem(spec, recipe, { meta: { authors: ['VRMX Engine playground'], licenseUrl: 'https://vrm.dev/licenses/1.0/' }, id, name: preset });
    await closet.addItem(mira, item.bytes, { spec });
    await closet.putOn(mira, id);
  }
  await closet.redrawAvatar(mira, { spec });
  const dressed = await vrmxaCore.writeBundle(mira);
  const read = async (/** @type {string} */ ref) => (ref === 'characters/mira.vrmxa' ? dressed : bytes(ref));
  return { ...S, bytes: read };
}

/** @param {{ R: any, bytes: (ref: string) => Promise<Uint8Array>, opts: any, outfit: any, now?: () => number }} o */
export async function clothCheck({ R, bytes, opts, outfit, now = () => 0 }) {
  const S = await withSkirt(await loadSample(bytes), bytes, { ...opts, outfit });
  // Mira on scripted input alone: no player behaviour reading devices
  S.doc = { ...S.doc, nodes: S.doc.nodes.map((n) => (n.id === 'mira' ? { ...n, behaviours: [] } : n)) };
  const world = (cloth = 'live') => buildWorld(R, S, { ...opts, cloth });
  const bare = (/** @type {any[]} */ run) => run.map(({ step, h }) => ({ step, h: Object.fromEntries(Object.entries(h).filter(([k]) => k !== 'service:cloth')) }));

  const play = async (/** @type {any} */ W, { from = 0, snap = false } = {}) => {
    const tree = W.tree, mira = tree.find('mira'), service = tree.services.get('cloth');
    const run = from === 0 ? [{ step: 0, h: worldHashes(tree) }] : [];
    let snapshot = null, ms = 0, most = 0, swing = 0, far = 0, n = 0;
    if (service) {
      const step = service.afterNodes.bind(service);
      service.afterNodes = (/** @type {number} */ dt) => { const t = now(); step(dt); const d = now() - t; ms += d; if (tree.clock.step > from + 2) most = Math.max(most, d); };
    }
    for (let k = from + 1; k <= CLOTH_STEPS; k++) {
      for (const [at, act] of CLOTH_SCRIPT) if (k - 1 === at) /** @type {any} */ (act)(mira);
      mira.input.move = move(k - 1);
      while (!tree.step()) await tree.settle();
      run.push({ step: k, h: worldHashes(tree, { physicsBytes: k % 60 === 0 }) });
      if (snap && k === CLOTH_SNAP_AT) snapshot = captureWorld(tree);
      const cloth = service?.moving.get('mira')?.cloth;
      if (!cloth) continue;
      const { place, want, count } = cloth.motion, hips = mira.vrm.humanoid.getRawBoneNode('hips').matrixWorld.elements;
      for (let a = 0; a < 4 * count; a += 4) {
        swing += Math.hypot(place[a] - want[a], place[a + 1] - want[a + 1], place[a + 2] - want[a + 2]); n++;
        far = Math.max(far, Math.hypot(place[a] - hips[12], place[a + 1] - hips[13], place[a + 2] - hips[14]));
      }
    }
    return { run, final: hashValue(run.at(-1).h), snapshot, items: service?.moving.get('mira')?.cloth.items.length ?? 0, ms: ms / (CLOTH_STEPS - from), most, swing: n ? swing / n : 0, far };
  };

  const a = await play(await world(), { snap: true }), again = await play(await world()), springs = await play(await world('springs'));
  const B = await world();
  restoreWorld(B.tree, a.snapshot);
  const b = await play(B, { from: CLOTH_SNAP_AT });
  const r3 = (/** @type {number} */ v) => Math.round(v * 1e3) / 1e3;
  return {
    steps: CLOTH_STEPS, final: a.final, components: Object.keys(a.run[0].h).length, run: packRun(a.run), items: a.items,
    twice: again.final === a.final && compareRuns(a.run, again.run) === null,
    restored: { at: CLOTH_SNAP_AT, final: b.final, same: b.final === a.final && compareRuns(a.run.slice(CLOTH_SNAP_AT + 1), b.run) === null },
    restAsWithout: springs.items === 0 && compareRuns(springs.run, bare(a.run)) === null,
    swing: r3(a.swing), farthest: r3(a.far), stepMs: r3(a.ms), slowestMs: r3(a.most), // times aren't compared
  };
}

/** What a run must show beyond its hashes. @param {any} r */
export const clothPerformed = (r) => r.twice && r.restored.same && r.restAsWithout && r.items >= 1 && r.swing > 0.005 && r.farthest < 1;

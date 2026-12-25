// What hangs over a place steps aside for whoever looks in from above (VRMX-S §6, S10): a node with the tag `overhead`,
// such as a ceiling, a roof or the floor above, is drawn only while the camera is lower than its underside. It is left out
// for the draw alone: the scene, its collision shapes and its snapshots know nothing of it, and warmUp compiles it all the
// same, so that coming down into the room costs no hitch.
import { Box3, Vector3 } from 'three';

/** The tag. */
export const OVERHEAD = 'overhead';
const _p = new Vector3(), _box = new Box3();

export class Overhead {
  constructor() {
    /** @type {any} */ this.tree = null;
    this.version = -1;
    /** The tree's tagged nodes, each with how far its underside is from its own place. @type {{ node: any, under: number }[]} */
    this.nodes = [];
    /** What is left out of the picture being drawn. @type {any[]} */
    this.out = [];
  }

  /** The nodes that are over the camera's head when it is inside, and under it when it looks in from above. */
  sync(tree) {
    if (this.tree === tree && this.version === tree.structureVersion) return;
    this.tree = tree; this.version = tree.structureVersion;
    this.nodes = tree.all().filter((/** @type {any} */ n) => n.tags?.includes(OVERHEAD)).flatMap((/** @type {any} */ node) => {
      node.object3d.updateWorldMatrix(true, true); // the box is read from the world matrices, its parents' included
      _box.setFromObject(node.object3d);
      return _box.isEmpty() ? [] : [{ node, under: _box.min.y - node.object3d.getWorldPosition(_p).y }];
    });
  }

  /** The nodes a camera at this height leaves out. @param {any} tree @param {number} height world metres */
  above(tree, height) {
    this.sync(tree);
    return this.nodes.filter(({ node, under }) => node.object3d.getWorldPosition(_p).y + under < height).map(({ node }) => node);
  }

  /** Leave them out of the next draw. Of several cameras (split screen) the lowest counts. @param {any} tree @param {any[]} cameras */
  hide(tree, cameras) {
    this.sync(tree);
    if (!this.nodes.length || !cameras.length) return;
    const height = Math.min(...cameras.map((c) => c.getWorldPosition(_p).y));
    this.out = this.above(tree, height).map((n) => n.object3d).filter((o) => o.visible);
    for (const o of this.out) o.visible = false;
  }

  /** And back. */
  show() { for (const o of this.out) o.visible = true; this.out = []; }
}

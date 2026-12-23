// The parts of the frames check (frames.js) that need no GPU and no DOM, so Node can test them
// (acceptance/test/frames-check.test.mjs): what the view must do after a still, and which film frames keep an image.
// acceptance/matrix.mjs imports the second.

/**
 * The view drawn as it is, then with its scene hidden, each read by `read` (the canvas's toDataURL). Both draws and
 * reads happen in one task: the page's frame loop and its resize observer can't come between them, and a canvas gives
 * the frame just drawn (toDataURL does on both backends in Chromium and WebKit; drawImage gives WebKit's last presented
 * frame, AB-L-0372, and a WebGL canvas is empty once presented). A view that stopped drawing gives the same picture twice.
 * @template T @param {any} host a RenderHost @param {() => T} read @returns {{ shown: T, hidden: T }}
 */
export function shownAndHidden(host, read) {
  const { scene } = host, was = scene.visible;
  const shot = (visible) => { scene.visible = visible; host.advanceNodeFrame(); host.render(1, false); return read(); };
  try { return { shown: shot(true), hidden: shot(false) }; } finally { scene.visible = was; }
}

/** The share of pixels that differ between two RGBA images (1 when their sizes do). */
export function changedShare(a, b) {
  if (a.length !== b.length) return 1;
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) n++;
  return +(n / (a.length / 4)).toFixed(4);
}

/**
 * Film frames whose images one load keeps, at most (`keepFrames`). Each is a full-size PNG from both exports, held in the
 * page and handed to the runner with the result: all 1,080 made a result of 9.5 GB, and it was lost on the way (Chromium's
 * page crashed as the runner fetched it). Eight is every frame a failed load has an image of (four per export).
 */
export const KEEP_MAX = 8;

/** The first KEEP_MAX of `frames`, each once, and how many others were left out. @param {number[]} frames */
export function capKept(frames) {
  const all = [...new Set(frames)];
  return { keep: all.slice(0, KEEP_MAX), leftOut: Math.max(0, all.length - KEEP_MAX) };
}

/**
 * The film frames a rerun keeps, from the failed load's odd frames (`film.odd`) and the frames its two exports disagree
 * on: first those the failed load has an image of, the only ones the rerun's image can be compared with. `leftOut` counts
 * every other frame that differed.
 * @param {{ frame: number, png?: string }[]} odd @param {number[]} framesDiffer
 */
export function framesToKeep(odd, framesDiffer) {
  const { keep } = capKept([...odd.filter((o) => o.png).map((o) => o.frame), ...framesDiffer.slice(0, 4)]);
  return { keep, leftOut: new Set([...odd.map((o) => o.frame), ...framesDiffer]).size - keep.length };
}

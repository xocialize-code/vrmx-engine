// What Node can show: which files are read exactly, and that the plugin leaves three's loader in charge where nothing is
// lost. The colours themselves need a browser: acceptance/stage/pictures.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { atRisk, drawable, exactPictures, losesColour, writesBytes } from '../src/index.js';

const chunk = (type, size = 0) => { const b = Buffer.alloc(12 + size); b.writeUInt32BE(size); b.write(type, 4, 'latin1'); return b; };
const png = (colourType, ...chunks) => { const head = chunk('IHDR', 13); head[17] = colourType; return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), head, ...chunks.map((c) => chunk(c, 9)), chunk('IDAT', 20), chunk('IEND')])); };

test('a picture is read exactly when it may have alpha or names a colour space', () => {
  assert.equal(atRisk(png(2)), false, 'RGB');
  assert.equal(atRisk(png(3, 'PLTE')), false, 'a palette');
  assert.equal(atRisk(png(2, 'sRGB', 'pHYs')), false, 'RGB, said to be sRGB');
  assert.equal(atRisk(png(6)), true, 'RGBA');
  assert.equal(atRisk(png(4)), true, 'grey and alpha');
  assert.equal(atRisk(png(3, 'PLTE', 'tRNS')), true, 'a palette with alpha');
  for (const c of ['iCCP', 'gAMA', 'cHRM', 'cICP']) assert.equal(atRisk(png(2, c)), true, c);
  assert.equal(atRisk(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), false, 'a JPEG');
  assert.equal(atRisk(new Uint8Array(Buffer.from('RIFF\0\0\0\0WEBPVP8L'))), true, 'a WebP');
  const inside = new Uint8Array(100); inside.set(png(6).subarray(0, 60), 7);
  assert.equal(atRisk(inside.subarray(7, 67)), true, 'a view into a larger buffer');
  assert.equal(atRisk(png(2).subarray(0, 40)), false, 'cut short: no further than its bytes');
});

test('where no colour is lost, three\'s own loader does the loading', async () => {
  assert.equal(await losesColour(), false); // Node decodes no pictures
  const asked = [], own = { isImageBitmapLoader: true, manager: undefined, load: (...a) => { asked.push(a); a[1]('picture'); } }, parser = { textureLoader: own };
  assert.equal(exactPictures(parser).name, 'VRMXG_exact_pictures');
  assert.notEqual(parser.textureLoader, own);
  assert.equal(parser.textureLoader.isImageBitmapLoader, true);
  assert.equal(await new Promise((ok, no) => parser.textureLoader.load('blob:x', ok, undefined, no)), 'picture');
  assert.equal(asked[0][0], 'blob:x');
});

test('a loader that makes no bitmaps is left as it is', () => {
  const own = { isTextureLoader: true }, parser = { textureLoader: own };
  exactPictures(parser);
  assert.equal(parser.textureLoader, own);
});

test('a canvas draws what it is given, an ImageData through a canvas of its own', () => {
  const bitmap = {}; assert.equal(drawable(bitmap), bitmap);
  const was = { ImageData: globalThis.ImageData, OffscreenCanvas: globalThis.OffscreenCanvas };
  class FakeData { constructor() { this.width = 3; this.height = 2; } }
  const put = [];
  Object.assign(globalThis, { ImageData: FakeData, OffscreenCanvas: class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return { putImageData: (d) => put.push(d) }; } } });
  try { const d = new FakeData(), c = drawable(d); assert.deepEqual([c.width, c.height, put[0] === d], [3, 2, true]); } finally { Object.assign(globalThis, was); }
});

test('an ImageData goes to a texture as its bytes, and everything else the usual way', () => {
  const said = [];
  class FakeData { constructor() { this.width = 3; this.height = 2; this.data = new Uint8ClampedArray(24); } }
  class GPUQueue { copyExternalImageToTexture(from) { said.push(['copy', from.source]); } writeTexture(...a) { said.push(['write', ...a]); } }
  const scope = { GPUQueue, ImageData: FakeData }, queue = new GPUQueue(), image = new FakeData(), bitmap = {}, texture = { format: 'rgba8unorm-srgb' }, size = { width: 3, height: 2 };
  assert.equal(writesBytes({}), false, 'no WebGPU');
  assert.equal(writesBytes(scope), true); assert.equal(writesBytes(scope), false, 'once');
  queue.copyExternalImageToTexture({ source: image, flipY: false }, { texture, mipLevel: 1, origin: { x: 0, y: 0, z: 4 }, premultipliedAlpha: false }, size);
  assert.deepEqual(said.pop(), ['write', { texture, mipLevel: 1, origin: { x: 0, y: 0, z: 4 } }, image.data, { bytesPerRow: 12, rowsPerImage: 2 }, size]);
  for (const [from, to] of [[{ source: bitmap }, { texture }], [{ source: image, flipY: true }, { texture }], [{ source: image }, { texture, premultipliedAlpha: true }], [{ source: image }, { texture: { format: 'bgra8unorm' } }], [{ source: image, origin: { x: 1, y: 0 } }, { texture }]]) {
    queue.copyExternalImageToTexture(from, to, size); assert.deepEqual(said.pop(), ['copy', from.source]);
  }
});

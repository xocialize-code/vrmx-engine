// @vrmxg/pictures: textures with their picture's own colours (README.md has the measurements).
//
// three's GLTFLoader asks for `createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })`. WebKit
// answers with a bitmap whose colours were multiplied by alpha all the same, and WebGPU takes them as they are: soft
// edges come out dark, and the colour under alpha 0 is gone on both backends. WebKit still gives a picture's exact bytes
// by one way, an <img> uploaded to a WebGL texture, so there the bytes are read back and handed on as ImageData, which
// both backends upload exactly. An ImageBitmap made from those bytes would not do: WebKit's WebGL and 2D canvas get it wrong.
//
// Whether a browser needs this is measured once, not guessed from its name. Presentation only: no simulated state.
import { Loader } from 'three';

const AS_STORED = /** @type {ImageBitmapOptions} */ ({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
/** One pixel, (255, 153, 179) at alpha 0, as a PNG. */
const HIDDEN = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4P3MzAwAHMgJM5QoypQAAAABJRU5ErkJggg==';

/** @type {WebGL2RenderingContext | null} */ let gl = null;
/** @type {Promise<boolean> | null} */ let loses = null;

/** An image's pixels as WebGL takes them, alpha apart from colour and no colour conversion. Throws when it can't. */
function pixels(source, width, height) {
  if (!gl || gl.isContextLost()) gl = new OffscreenCanvas(1, 1).getContext('webgl2', { depth: false, antialias: false });
  if (!gl) throw new Error('pictures: no WebGL');
  if (Math.max(width, height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error(`pictures: ${width}×${height} is too large to read`);
  const texture = gl.createTexture(), frame = gl.createFramebuffer(), out = new Uint8ClampedArray(width * height * 4);
  try {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    const error = gl.getError();
    if (error || gl.isContextLost()) throw new Error(`pictures: WebGL could not read the picture (${error})`);
  } finally { gl.deleteFramebuffer(frame); gl.deleteTexture(texture); }
  return out;
}

/** Does this browser lose a picture's colour under transparency? Measured once, on one pixel. False where it can't tell. */
export function losesColour() {
  return loses ??= (async () => {
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function' || typeof Image !== 'function') return false;
    try {
      const png = new Blob([Uint8Array.from(atob(HIDDEN), (c) => c.charCodeAt(0))], { type: 'image/png' });
      const bitmap = await createImageBitmap(png, AS_STORED), [r, g, b] = pixels(bitmap, 1, 1);
      bitmap.close();
      return r !== 255 || g !== 153 || b !== 179;
    } catch { return false; }
  })();
}

/**
 * Can a browser get this file wrong? A PNG with neither alpha nor a colour profile can't be, nor can a JPEG without
 * alpha (one with a profile can, and is not handled: none has been met). Anything else might be.
 * @param {Uint8Array} bytes
 */
export function atRisk(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47) return true;
  if (bytes[25] === 4 || bytes[25] === 6) return true;
  for (let at = 33; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === 'IDAT') return false;
    if (['tRNS', 'iCCP', 'gAMA', 'cHRM', 'cICP'].includes(type)) return true;
  }
  return false;
}

const WRITES = Symbol.for('vrmxg.pictures.writesBytes');
/**
 * WebKit's WebGPU reads an ImageData's memory after copyExternalImageToTexture has returned, and by then it may be another picture's: the texture stays empty or shows that one, and nothing says so (README.md,
 * "What becomes of ImageData"). So an ImageData's bytes are written with writeTexture, which takes them at once. The same bytes end up in the texture; everything else goes the usual way. Once a page.
 * @param {any} scope the browser's globals
 */
export function writesBytes(scope = globalThis) {
  const queue = scope.GPUQueue?.prototype;
  if (!queue?.writeTexture || queue[WRITES]) return false;
  const copy = queue.copyExternalImageToTexture;
  queue.copyExternalImageToTexture = function (from, to, size) {
    const image = from?.source, at = from?.origin;
    const plain = typeof scope.ImageData === 'function' && image instanceof scope.ImageData && !from.flipY && !to.premultipliedAlpha && /^rgba8unorm/.test(to.texture?.format) && !(at?.x || at?.y || at?.[0] || at?.[1]);
    if (!plain) return copy.call(this, from, to, size);
    const { mipLevel = 0, origin = { x: 0, y: 0, z: 0 } } = to;
    this.writeTexture({ texture: to.texture, mipLevel, origin }, image.data, { bytesPerRow: image.width * 4, rowsPerImage: image.height }, size);
  };
  queue[WRITES] = true;
  return true;
}

/** The picture's own bytes, through an <img>. */
async function exactly(blob) {
  writesBytes();
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: w, naturalHeight: h } = image;
    return new ImageData(pixels(image, w, h), w, h);
  } finally { URL.revokeObjectURL(url); }
}

/**
 * A picture for a texture, not flipped, its colours as stored: an ImageBitmap, or an ImageData in a browser that would
 * lose some of them. Close it with `close?.()`.
 * @param {Blob} blob a PNG, JPEG or other picture the browser reads
 * @returns {Promise<ImageBitmap | ImageData>}
 */
export async function readPicture(blob) {
  if (await losesColour() && atRisk(new Uint8Array(await blob.arrayBuffer()))) {
    try { return await exactly(blob); } catch (e) { console.warn(`${/** @type {Error} */ (e)?.message ?? e}; the browser's own reading is used`); }
  }
  return createImageBitmap(blob, AS_STORED);
}

/** A texture's picture as something a 2D canvas draws: `drawImage` takes no ImageData. */
export function drawable(picture) {
  if (typeof ImageData !== 'function' || !(picture instanceof ImageData)) return picture;
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  canvas.getContext('2d').putImageData(picture, 0, 0);
  return canvas;
}

/** GLTFLoader's picture loader, in front of three's own: that one still loads wherever it can be trusted. */
class PictureLoader extends Loader {
  /** @param {any} own the parser's ImageBitmapLoader */
  constructor(own) {
    super(own.manager);
    this.own = own;
    this.isImageBitmapLoader = true; // GLTFLoader makes the Texture itself for one of these
  }
  load(url, onLoad, onProgress, onError) {
    losesColour().then((lossy) => {
      if (!lossy) { this.own.load(url, onLoad, onProgress, onError); return; }
      const { own } = this, { manager } = own, at = manager.resolveURL((own.path ?? '') + (url ?? ''));
      manager.itemStart(at);
      fetch(at, { credentials: own.withCredentials || own.crossOrigin !== 'anonymous' ? 'include' : 'same-origin', headers: own.requestHeader })
        .then((r) => { if (!r.ok) throw new Error(`${at}: ${r.status}`); return r.blob(); })
        .then(readPicture)
        .then((picture) => { onLoad?.(picture); manager.itemEnd(at); })
        .catch((e) => { onError?.(e); manager.itemError(at); manager.itemEnd(at); });
    });
  }
}

/**
 * A GLTFLoader plugin: the file's pictures keep their own colours. `loader.register(exactPictures)`. Their textures'
 * `image` may then be an ImageData (see `drawable`).
 * @param {any} parser
 */
export function exactPictures(parser) {
  if (parser.textureLoader?.isImageBitmapLoader) parser.textureLoader = new PictureLoader(parser.textureLoader);
  return { name: 'VRMXG_exact_pictures' };
}

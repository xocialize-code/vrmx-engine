// A texture's own colours under transparency (@vrmxg/pictures), on both backends: a picture whose rows go from solid to
// fully clear, put in a .glb, read by the engine's loader and sampled by the renderer. Every pixel's colour must be the
// file's, on a solid material (alpha 0 too: nothing hides it there) and blended over white. The same file through
// three's loader alone is measured beside it, not judged: in WebKit it loses them, elsewhere both are right.
//   node acceptance/stage/pictures.mjs [--no-write]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { withStage, RESULTS } from './run.mjs';

const ALPHAS = [255, 254, 128, 64, 16, 1, 0], W = 256, H = ALPHAS.length;
const colour = (x) => [x, 255 - x, (x * 7) & 255];

/** The picture as a PNG; `profile` gives it a chunk that names another colour space, which a texture must ignore. */
function png(profile) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4); return out; };
  const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32BE(v, i * 4)); return b; };
  const rows = Buffer.alloc((W * 4 + 1) * H);
  ALPHAS.forEach((a, y) => { for (let x = 0; x < W; x++) rows.set([...colour(x), a], y * (W * 4 + 1) + 1 + x * 4); });
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.concat([u32(W, H), Buffer.from([8, 6, 0, 0, 0])])),
    ...(profile ? [chunk('gAMA', u32(100000))] : []), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
/** One triangle whose material wears the picture. */
function glb(picture) {
  const shape = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1]).buffer), pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const bin = pad(Buffer.concat([shape, picture]), 0), json = pad(Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], buffers: [{ byteLength: bin.length }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
    bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 24 }, { buffer: 0, byteOffset: 60, byteLength: picture.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }], textures: [{ source: 0 }], images: [{ bufferView: 2, mimeType: 'image/png' }],
  })), 0x20);
  const head = (n, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(n); b.write(type, 4, 'latin1'); return b; };
  const top = Buffer.from('glTF\x02\0\0\0\0\0\0\0', 'latin1'); top.writeUInt32LE(28 + json.length + bin.length, 8);
  return Buffer.concat([top, head(json.length, 'JSON'), json, head(bin.length, 'BIN\0'), bin]);
}

const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const level = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055);
/** The worst pixel of each alpha's row, in levels of 255 as seen. */
function worst(rows, blended) {
  return Object.fromEntries(ALPHAS.map((a, y) => {
    let most = 0;
    for (let x = 0; x < W; x++) colour(x).forEach((c, i) => { const want = blended ? linear(c) * (a / 255) + 1 - a / 255 : linear(c); most = Math.max(most, Math.abs(level(rows[y][x * 4 + i]) - level(want))); });
    return [`alpha ${a}`, +most.toFixed(2)];
  }));
}

const files = new Map([['plain.glb', glb(png(false))], ['profile.glb', glb(png(true))]]);
const results = await withStage({ who: 'acceptance/stage/pictures.mjs', files }, async ({ page }) => {
  const out = {};
  for (const ref of files.keys()) for (const plain of [false, true]) {
    const r = await page.evaluate(({ ref, plain }) => /** @type {any} */ (window).stage.picture(ref, { plain }), { ref, plain });
    out[`${ref.slice(0, -4)}, ${plain ? "three's loader" : "the engine's loader"}`] = { image: r.kind, opaque: worst(r.opaque, false), blended: worst(r.blended, true) };
    out.losesColour = r.loses;
  }
  return out;
});
const pass = Object.values(results).every((r) => !r.errors.length && Object.entries(r).every(([k, v]) => !k.endsWith("the engine's loader") || [...Object.values(v.opaque), ...Object.values(v.blended)].every((n) => n <= 1)));
if (!process.argv.includes('--no-write')) fs.writeFileSync(path.join(RESULTS, 'pictures.json'), JSON.stringify({ check: 'a texture sampled against its file, solid and blended over white: the worst pixel of each alpha, in levels of 255 (at most 1 through the engine\'s loader)', pass, results }, null, 1) + '\n');
console.log(JSON.stringify(results, null, 1), pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);

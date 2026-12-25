# @vrmxg/pictures

Textures with their picture's own colours, in every browser. WebKit (Safari, and every WKWebView) loses them under
transparency; here they are read another way, and other browsers go on as before.

```js
import { exactPictures, readPicture, drawable } from '@vrmxg/pictures';
loader.register(exactPictures);                 // a GLTFLoader: its textures' pictures
texture.image = await readPicture(pngBlob);     // one picture, not flipped, colours as stored
canvas2d.drawImage(drawable(texture.image), 0, 0);
```

`parseVRM` and `parseGLB` register it already. An app with a GLTFLoader of its own must do so itself.

**In WebKit a texture's `image` may be an `ImageData`,** not an `ImageBitmap`: `drawImage` refuses one (use `drawable`),
and it has no `close` (`image.close?.()`).

## What WebKit does

A glTF picture has straight alpha, and three asks for it so (`createImageBitmap` with `premultiplyAlpha: 'none'`). WebKit
multiplies the colours by alpha all the same. Measured on macOS 27.4, the worst channel's error in levels of 255, by alpha:

| Way to a texture | 255 | 128 | 64 | 16 | 1 | 0 |
|---|---|---|---|---|---|---|
| WebGPU, three's loader | 0 | 127 | 191 | 239 | 254 | 255 |
| WebGL, three's loader | 0 | 1 | 2 | 8 | 127 | 255 |
| Either, an `ImageBitmap` made premultiplied, or an `<img>` on WebGPU | 0 | 1 or more | 2 or more | 8 or more | 127 or more | 255 |
| WebGL, an `<img>` | 0 | 0 | 0 | 0 | 0 | 0 |
| Either, `ImageData` | 0 | 0 | 0 | 0 | 0 | 0 |

So soft edges were dark on WebGPU, and on both backends a solid material whose picture has alpha 0 somewhere turned black
there. On WebGPU a picture that names another colour space (`gAMA`, `iCCP`) was converted too, by up to 79 levels; a
glTF texture must ignore it. The one exact way in is an `<img>` uploaded to a WebGL texture, and the one exact way on is
`ImageData`. (An `ImageBitmap` made from that `ImageData` is right on WebGPU and wrong on WebGL and a 2D canvas.)

## What becomes of `ImageData`

three hands an `ImageData` to WebGPU with `copyExternalImageToTexture`. WebKit reads its memory only after that call has returned. When several pictures are handed over close together, a texture can stay empty (black) or hold
another picture, without an error. Measured in a WKWebView on macOS 27.4, with a character's hair loaded again in another color twenty times: 7 of 20 came out black, and one texture read back from the card held the rim picture's
gray. A picture uploaded a second time was always right. With `writeTexture`, which takes the bytes at once: 0 of 20. (Found with the page covered by another window, where everything is uploaded in one go.)

So the first `ImageData` this package makes also has the page's `GPUQueue` write the bytes of every `ImageData` (`writesBytes`), three's own calls among them. The bytes are the same. What is flipped, premultiplied or no
`rgba8unorm` goes the usual way, as every other source does.

## How it is used

- **Who gets it:** `losesColour()` decodes one pixel and looks, once a page. When WebKit is mended, this switches itself off.
- **Which files:** those with alpha, or a colour space of their own (`atRisk`). Solid PNGs and JPEGs take the usual way.
  A JPEG with a colour profile is not handled.
- **If it fails** (no WebGL, a picture too large) it says so in the console and the browser's own reading is used.
- **Seen:** the specification's fixture character, 13,731 of 691,200 pixels off by more than 6 levels on WebGPU before (her eyelid creases and
  blush grey), none now: WebKit and Chromium draw the same picture, on both backends.
- **Cost:** that character loads in 0.97 s instead of 0.90 s. About 100 ms for 2048 × 2048 pixels of noise on an M-series Mac, against 10 ms; most of it is the decoding,
  which a bitmap does off the main thread and this waits for.

Checks: `npm test` (which files, and that other browsers are left alone); `node acceptance/stage/pictures.mjs` (the colours,
sampled by the renderer on both backends, in Chromium).

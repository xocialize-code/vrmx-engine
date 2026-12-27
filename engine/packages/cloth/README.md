# @vrmxg/cloth

Skirts and dresses that move as cloth instead of on spring bones. A net of 240 points (24 round her, 10 from hip to hem) is
worked out from the finished mesh while a character loads. In each step a small WebAssembly solver moves the net on her
skin, and the garment follows it like bones. Nothing in a file changes, and springs stay the fallback. **Off unless a game
or a character asks for it.**

```jsonc
// game.json: every character in the game        // or one Character node, whose own word comes first
{ "cloth": "live" }                              { "type": "Character", "props": { "cloth": "live" } }
```

In the editor it's Project Settings › Skirts, and the Character's Cloth. In the playground, `?skirt` puts Mira in a skirt
that moves as cloth, and `?skirt=springs` shows the same clothes on their own bones.

```js
import { installCloth, wantsCloth } from '@vrmxg/cloth';
// after installCharacters, before library.prepare(doc): each body's cloth is worked out while it loads
if (wantsCloth(doc, prefabs, game.cloth)) installCloth(tree, { game: game.cloth });
```

Install it only for a scene that wants it. The service has state, and state is in the world hashes, so a scene without it
keeps the hashes and recordings it had.

**What hangs** is found from the meshes alone, with no list of garment types (`wear.js`, `whatHangs`):
- What goes all round her below the hips: skirts, dresses, and a shirt's hem over a skirt.
- What lies on that, such as an apron.
- Trousers, tights and socks lie close to one leg and stay on her bones. So do a tail, a belt's end and a coat that is open
  in front. Sleeves aren't done.

**Its fabric.** A garment may say how stiff its cloth is, on its materials: `extras.vrmxaCloth.stiffness`, from 0 (light silk) to
1 (leather); VRMX-W §5 has the scale. The stiffer it is, the less the hem swings on when she turns and stops. A garment that
says nothing moves like a middling cotton (0.47). Where a garment has several fabrics, or several garments share the net, it
takes their mean, each by how much of it hangs. The net is coarser than the cloth it stands for, so a garment's stiffness
counts for less here (`COUNTS` in `tube.js`).

**A step.** The nodes move first (her animation, springs and ragdoll), then `afterNodes` moves the cloth, in eight substeps:
the top two rows ride on her skin; the rest fall, stretch and fold, stay near where the garment's own weights would have
them, and are pushed out of her skin and off the floor, with friction. She may sink into the floor by up to 10 cm when she
lies on it, and the cloth beside her with her.
- It is **hung anew** on the first step she has a body in, when she puts something on, and when she is set down somewhere else
  (more than 1 m in one step, unless she was as fast in the step before, or more than a quarter turn).
- Faster than 12 m/s, in a long fall or a car, she takes the cloth along: it hangs in the wind of 12 m/s, no more.
- More than 128 m from the middle of the world the solver counts from a place near her, so its 32-bit numbers stay fine
  enough. What is drawn there is as exact as the rest of her.
- The floor is the height of the character's own node. Slow motion and a pause (`timeScale`) reach the cloth too.
- A character drawn at another size than her own keeps her springs.
- Her springs run on underneath, so her own state is what it was. A character who loaded with live cloth can be switched to
  springs and back while she moves (`props.cloth`); one who didn't has nothing planned and stays on springs, as does anyone
  who joins a scene that had nobody asking for cloth when it loaded.

**Determinism and saves.** Inside the determinism boundary. The solver uses only `+ - * /` and square roots, and fixed-width
SIMD without the relaxed instructions. Node, Chromium and WKWebView give the same hashes on every step
(`acceptance/cloth/`). A saved world holds 15 KB for each such character and goes on exactly from there. A save made
without live cloth loads too: the skirt is hung on the next step. A save made with it is refused by a game that has turned
it off since.

**Between steps** the host draws the net blended at the frame's α (`blend`), as it does everything else. Presentation only.

**What it costs** (M5 Max, a skirt): 0.55 ms a step for a character in Chromium and WKWebView, 0.66 ms in Node; about 60 ms
once while a body loads, off the step.

**What it doesn't do.** Chairs and tables don't push the cloth, nor do other characters. A knee kicked high stretches the
cloth over it. When she sits on the floor, a patch of what she wears underneath can show at the seat. Of a fabric only its
stiffness counts, not its weight or how far it stretches.

| File | |
|---|---|
| `solver/solver.c` | The solver. `node solver/build.mjs` makes `src/solver.js` from it (Apple's or LLVM's clang, and wasm-ld); `--check` says whether that file is up to date |
| `src/tube.js` | The net, planned round a garment |
| `src/motion.js`, `src/turns.js` | The net moved; its points' turns |
| `src/skin.js`, `src/wear.js` | Her skin with fewer triangles; what hangs, and each mesh's second skeleton and weights |
| `src/service.js` | The `cloth` service |

The solver goes back to FashionCraft's (MIT; `LICENCE-FASHIONCRAFT.txt`), rewritten for few points on a
moving body. meshoptimizer's simplifier (MIT; `LICENCE-MESHOPTIMIZER.txt`) comes with three.js. Every build that carries this
package carries both notices.

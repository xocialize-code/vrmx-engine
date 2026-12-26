# @vrmxg/character

M0 W3 (AB-T-0504). VRMXA and VRM characters for the scene tree, inside the determinism boundary (AB-D-0248).

```js
import { installPhysics, loadRapier } from '@vrmxg/physics';
import { installCharacters } from '@vrmxg/character';

installPhysics(tree, await loadRapier());                       // first: characters get a capsule and a controller
const lib = installCharacters(tree, { resolve: (ref) => bytesOf(ref), vrmxaCore }); // vrmxa-core injected (AB-D-0249)
await lib.prepare(sceneDoc);                                     // VRMs parse asynchronously, one per Character node
tree.instantiate(sceneDoc);
tree.find('mira').input.move = [0, 1.4];                         // m/s; .input.jump = true to jump
```

## Pieces

| File | What |
|---|---|
| `load.js` | `parseVRM` (VRM 0.x turned to face +Z, facing kept off `vrm.scene`) and `parseVRMA`, with optional stub textures for headless runs |
| `library.js` | The `characters` service: reads `.vrmxa` bundles through `vrmxa-core` (`readBundle`, `equippedState` for worn tags, `resolveSlots`) or plain `.vrm`; parses one VRM per Character node and each clip once; per-asset and project animation sets |
| `graph.js` | `LocomotionGraph`: a state machine on VRMXA slots (idle ⇄ move, jump → fall → land), a 1D walk/run blend by the clips' authored speeds with a shared phase, crossfades on every change (slot `blendIn`), clip choice by weight from the character's random stream. A stateless driver: it sets every action's time and weight each step; its state is a few numbers |
| `character.js` | `CharacterNode`: intent (`input` or `goTo`) → gravity, jump and the physics kinematic controller, facing turned towards the movement → graph → pose (`mixer.update(0)`) → travel root motion removed from the hips → `vrm.update(dt)` (look-at, expressions, constraints, springs at the fixed step). Actions: `say`, `goTo`, `emote`, `lookAt`; `lookAway({ side })` (M3 W2: thinking) aims the gaze 0.4 m to one side of the look target and 0.3 m up, in `ctrl` so it snapshots. `getState()` / `setState()`: every node's local transform, springs (the vendored three-vrm's state API), look-at, expressions, graph, controller. `BoneAttachmentNode` rides on a humanoid bone |

## Layers and IK (M2 W8)

**Layers.** These are proposed to VRMXA as G10, "a mask per clip or slot". A slot entry may carry a `mask`: `fullBody` (the default), `upperBody`, `lowerBody`, `arms`, `hands` or `face`, and a masked clip plays over the state's full-body pose on its bones only (`masks.js` lists them by VRM humanoid bone):
- **hold:** a set's `hold` slot layers over every state except sitting and the full-body actions, fading with them. The sample's sword set holds its idle on the upper body, so with the sword in hand Mira walks and runs with it raised.
- **gestures:** a masked one-shot (`startAction('greet')` with an `arms` entry) plays over locomotion instead of replacing it, so she waves while walking. `graph.gesturing` is true while it plays.

Masked clips are subclips made when the body is put on, in a fixed order, so the mixer accumulates the same way in every run. A layer's share f of its bones is weighted B·f/(1−f) against the full-body weight B (the mixer averages by weight). Both layers are in the graph's state.

**IK.** `ik.js` is an analytic two-bone solve (law of cosines through the portable `Math.acos`, quaternions from unit vectors). It runs on the normalized bones after the mixer and before `vrm.update`:
- **feet:** rays down from above each ankle and the root. A foot over lower ground drops the pelvis; each leg then reaches its own ground, smoothed over a few steps. Flat ground runs no IK at all, so poses and hashes stay as they were. `footIK: false` turns it off.
- **hands:** `reach({ hand, point | target, part?, seconds })` bends the arm to a point, a node or an item's part, fading in and out. The interaction service reaches for an item's `Grip`, `Knob` or `Handle` part (or a verb's `grip`) on interact, so opening the cupboard reaches for its knob.

The feet's offsets and the reach are in the character's controller state, so they are in the snapshot. So is an emote
(`ctrl.emote = { name, until }`, cleared at the start of the step it ends on). It used to be a closure timer, which a
snapshot can't hold, so a scrub into the film refused the world (M2 W12).

## Bodies of every size: standing, sitting, holding with both hands

Poses and clips are made on one figure. Three things are put right for the body that wears them, each step and by
that body's own measures. None is in the snapshot but what the feet are lifted by (`ctrl.feet`).

- **Standing.** The physics controller keeps its capsule 2.5 cm above the ground (`above` on what
  `createCharacterController` returns), or it would stall on it. The body is drawn that much lower, so the soles are on
  the ground. The node, the capsule and everything that asks for them are where they were.
- **Sitting** (`seat.js`, VRMX-I §8.2, I35). The hip joint goes over the seat's point: the `sitIdle` clip says how far its
  hips are from the character's origin (the starter clips' go 27 cm back). The underside of the body goes 2.5 cm under the
  point: from the hip joint it is 5.6 cm and 8 % of the height of the standing hips, within 6 mm on seven bodies 1.2 to
  1.9 m tall. A foot that would go through what is under it stands on it, level, and the knee comes up; one that ends up to
  4 cm above it comes down to it; others hang. The rays start at the height of the seat, so a table doesn't count, and
  where something stands in one foot's place the ground under the other one does. `footIK: false` leaves the legs alone.
- **Both hands on one thing** (`both-hands.js`, VRMX-A §8.4, D54). A clip whose record has `bothHands: "rightHand"` (or
  `leftHand`) has the other hand on what that one holds. Where, is read from the clip on its own skeleton, and the arm is
  bent to there, by the share of the pose such clips have. A reach with that hand goes first.

With several clips in `sitIdle`, the first one says where the seat is: they are taken to be made on one root.

## Character layers (M5 W7)

Named layers over everything above (`layers.js`; the design is [LAYERS.md](LAYERS.md), decision AB-D-0289): each has a
bone mask (a `masks.js` group or a list of VRM humanoid bones), a blend type and a weight, applied in order after the
mixer, on the normalized bones. Without a `layers` prop a character has `upperBody`, `arms`, `face` (overwrite) and
`additive` (fullBody). `playLayer({ layer, clip | slot, loop, rate, fade, weight })`, `stopLayer`, `layerWeight` (also
registry actions); a sequence's animation track with `layer` plays there; `@vrmxg/interact` plays a take verb's
`carry` on the upper body until `interact.release`. Overwrite slerps towards the layer's pose by its weight; additive
multiplies in its rotation from rest (the identity on normalized bones) scaled by its weight. Weights fade by whole
steps; the slerps go through `dmath`. What plays is in `getState().layers`, only while a layer plays, so characters
without one hash as before (`acceptance/compare.mjs` 20 of 20, the canonical simulation digests unchanged).

## What a hand holds (VRMX-W §8.2)

A worn item can say how the fingers close on it: `attach.fingers` (and a state's own `fingers`), one turn per VRM finger
bone, for the normalized bones. `grips.js` poses them after the animation, the layers and IK, before `vrm.update`, so
the hand closes over every clip: `gripOf(manifest, state)` is one item's grip (a state without `fingers` uses the
attachment's while it stays on the attachment's bone, and has none on another) and `gripsOf(worn)` the hand's (the item
later in `worn.items` wins a shared bone). A clip from a set the item itself brought (`from` in `animations.json`)
moves its own fingers, by the share it has of the pose. The character reads what it wears when it is prepared;
`setWornItems(worn)` changes it (the closet calls it on the step the change lands). `avatar.vrm` is never posed. What is
held isn't in the snapshot: it follows from what is worn, and only a character that holds something has `ctrl.grip`, so
every other character hashes as before. `acceptance/stage/held.mjs` draws it on both backends.

## Expression states (VRMX-A §6.4, AB-A-0386)

```js
who.showState('angry', { intensity: 0.8 });       // for a moment: its slot plays, then back to the mood
who.showState({ state: 'shy', hold: true });      // the mood, until another (the form a scene's connection calls)
who.showState();                                  // let go of both
```

One word shows on the face, the eyes, the mouth and the blush together. The word is one of the seven states (`default`,
`happy`, `angry`, `sad`, `confused`, `love`, `scared`) or any of the specification's alias table; its intensity is the
word's own unless given. `showState` returns `{ state, intensity, voice }`, where `voice` is how a line said now sounds.
- **Where it is kept:** `ctrl.mood` and `ctrl.feel` (with the step the moment ends on), so both are in the snapshot. A
  character that never shows a state has the state it had. `states.js` derives the rest from them on each step.
- **The face** is `avatar.vrm`'s expression for the state at the intensity. A band's own face, and a face whose mouth a
  mouth state takes, are the same shapes put together here. A VRM without `confused`, `love` or `scared` shows §6.4's table.
- **Eyes and mouth** switch above 0.5, or within a band that names them: finished textures put on their materials, a
  sculpted mouth added to the face mesh's positions, a lips patch put in the skin texture's region for it. While the character speaks, the
  mouth is its own.
- **The blush** is the opacity of the material `avatar.vrm` marks (D45). An older file, with its blush painted into the
  skin, gets that material when it is read; a state can then raise the blush, not lower it.
- **The slot** (`emote.<state>`) plays for a moment when the character has one: over the body when its entry is masked,
  else only when standing still. An `emote` comes before a state, and ends a moment.
- **What it needs:** `vrmxaCore.states` and `vrmxaCore.layers`, vrmx-core's modules under those names, and for older
  files `vrmxaCore.edit` (`blush.js` and `face.js`). Without them, `showState` says so.
- **Who uses it:** the director shows every face this way (the `showState` action). A line said while a state shows gives
  a live voice provider its `style`; Kokoro has none, so the sample's voices sound the same.
- **In a sequence,** an expression track shows the face alone. `setExpression('love', w)` on a VRM without that expression
  shows the table's face.

## Rules it follows

- **One VRM per node, never cloned.** `library.prepare(doc)` before `instantiate`; `prepareNode` before a runtime add.
- **No private three-vrm fields in engine code.** Spring state goes through `@vrmxg/three-vrm`'s
  `VRMSpringBoneManager.getState/setState`; look-at uses its public `yaw` / `pitch`.
- **Slots follow what is worn.** `equippedState` gives the bundle's tags; `setEquippedTags` re-resolves the slots.
- **Travel clips move the character** at their authored speed; their forward drift is removed from the hips.
- **Without physics** characters walk on flat ground at y = 0 (tests, tooling).

## Results (AB-R-0939)

Tests (`npm test`; they skip, and say so, without `VRMXA_Specification` and `vrmxa-core` beside the repo):
walk, run and jump from scripted input (idle → move → jump → fall → land → idle; 1.4 and 4 m/s blends; facing; a
~1 m jump); slots switch to an item's set on its tag through vrmxa-core's `resolveSlots`; two runs bit-identical at every
step; a snapshot mid-crossfade restored into a new tree re-simulates bit-identically; look-at, emote, say, goTo and a
hand attachment; travel root motion.

**Step cost** (`bench/`, WKWebView over loopback, the full `tree.step()` with physics, controllers, graphs and springs,
VRoid-class characters with 106 spring joints walking circles): 20 characters 1.92–2.01 ms per step, 0.10 ms each
(AB-R-0924 measured about 3 ms for 20 including render-matrix work). Raw files in `bench/results/`.

## Bench

```bash
node bench/make-assets.mjs     # copies the local vroid10.vrm and the generated clips into bench/public/models (git-ignored)
cd bench && npx vite build     # then load bench/dist in the WKWebView harness (spike-cinematics/mac)
```

# @vrmxg/input

M0 W4 (AB-T-0505). Named actions bound to keys, mouse and gamepads, latched once per simulation step, recorded and
replayed; and the player controller. Inside the determinism boundary: devices are read once per step, and only the
latched values reach the simulation.

```js
import { installInput, KeyboardDevice, MouseDevice, GamepadDevice } from '@vrmxg/input';
const input = installInput(tree, project.input);          // first service: it latches before any node runs
input.addDevice(new KeyboardDevice().attach(window));
const mouse = input.addDevice(new MouseDevice().attach(canvas)); canvas.onclick = () => mouse.lock();
input.addDevice(new GamepadDevice());
input.record();  /* … */  const rec = input.stop();       // plain JSON
input.replay(rec);                                         // from rec.start on, frames come from the recording
```

| Piece | What |
|---|---|
| `ActionMap` | `vrmxg.json` `input.actions`: axis or button actions with key, mouse (deltas, wheel, buttons) and gamepad (axes with deadzones, buttons) bindings. `DEFAULT_ACTIONS`: WASD/arrows, mouse look, Space jump, Shift run, E / click interact, Q the next thing an item offers, C next camera, a standard gamepad |
| Devices | `KeyboardDevice` (codes held; released on blur), `MouseDevice` (deltas accumulated between steps, wheel, buttons, pointer lock), `GamepadDevice` (the first standard-mapping pad, polled once per step; `rumble()` is output only), `VirtualDevice` (scriptable, for tests and tools) |
| `InputService` (`input`) | Latches one frame per step: `axis(name)`, `isDown`, `pressed` (went down this step), `released`. `record()` / `stop()` / `replay(rec)`; a replay ignores live devices, reads the recording's actions by name (a map that has got more since is fine, and those stay untouched) and refuses one with an action the map doesn't have. `getState()` for world snapshots. `carryTo(next)` (M5 W2) hands the latched frame, a recording in progress and a replay to the next scene's input service, so one recording covers a session of several scenes |
| `PlayerController` (`player`) | Move / run / jump → a Character's intent, relative to the current camera's yaw. One step (1/60 s) of latency: behaviours run after their node |

Tests (`npm test`, no models needed): the map (keys, deadzones, unbounded mouse deltas, any-binding buttons); 10 s of
scripted keyboard, mouse and gamepad recorded, saved as JSON and replayed to the identical state with live devices
ignored; button edges; a mismatched recording refused. The character-level version is in `@vrmxg/camera`'s
integration test.

## Choices and rebinding (M5 W3, AB-T-0618, AB-D-0287)

| Piece | What |
|---|---|
| Choices | `choose(name, value)` (a UI, at any time) hands a choice to the simulation: the next step latches it with the frame, game code reads it on that step only with `choice(name)`, and a recording keeps it as a third element of that frame (`{ name: value }`, sorted by name). A recording that holds one is version 2 (a version 1 reader would drop it); one without is version 1 as before. A replay ignores `choose`. Values are strings, numbers or booleans. `@vrmxg/voice`'s conversations use `dialogue.choose` and `dialogue.advance`. A click, a gamepad's accept and a screen reader's activation are the same choice, which is why it isn't a button action |
| Holding the devices | `hold(owner)` / `release(owner)`: while anyone holds them (`holders`, `muted` says whether), the actions read nothing from the devices; choices still pass. Each holder has its own claim (the game UI's overlay during a conversation, the app's pause menu), so neither lets go of the other's. A button held when the last claim goes stays up until let go (the press that answered isn't also a jump); an axis (a direction held) reads again at once. `muted = true / false` is the one-owner form (owner `'muted'`). Claims go with a scene change. It gates live devices only: what is latched is recorded, and a replay never looks at it. **An app that holds must release**: a claim nobody gives back leaves the player with no keys or gamepad (the overlay can't release another holder's claim, by design) |
| `peek()` | What the devices hold now (`{ keys, mouse: { buttons }, gamepad }`), without taking anything from the step (mouse deltas stay for it). For menus and a settings list waiting for a key; game code reads the latched frame |
| Rebinding | `rebind(action, bindings)` replaces what an action is bound to; the next step uses it. `bindings()`, `resetBindings(action?)`, `overrides()` (what differs from the project's map, for a settings store) and `applyOverrides(o)` (the project's map with these; what doesn't fit this game is left out and listed in `ignored`, never thrown). `checkBinding(type, b)` says what is wrong with a binding. The actions, their types and their order never change, so a recording, which names actions and holds values, replays the same whatever the bindings were or are. Bindings are the player's settings: not in the snapshot; carried across a scene change with a choice not yet latched and the holders |

`ActionMap` takes its own copy of the map it is given, so rebinding one world never changes `DEFAULT_ACTIONS` or another
world. Tests: `test/choices.test.mjs` (latched for one step, in the recording, replayed on the same step with no UI, a
choice handed over at a scene change, holders, `peek`) and `test/rebind.test.mjs` (the next step, overrides round trip,
damaged overrides listed, a recording made before a rebinding replaying the same after it, bindings carried). No replay
hash or recording of an existing scene changed: a step without a choice has the same state and frame as before.

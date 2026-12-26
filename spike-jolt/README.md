# Jolt against our Rapier: a second look

*2026-12-26. A throwaway pilot on the branch `spike/jolt-pilot`; nothing in the engine or in VRMX Studio is changed. It
follows [spike-physics](../spike-physics/README.md) (2026-11-17), which chose Rapier and only timed Jolt. Upstream
[jrouwe/JoltPhysics](https://github.com/jrouwe/JoltPhysics) through its official build `jolt-physics` 1.1.2, against
`@dimforge/rapier3d-deterministic-compat` 0.21.0, bare and as `@vrmxg/physics` uses it (engine at 94cdd3b).*

## Verdict

**Stay on Rapier.** Jolt is a sound engine and passes the test that could have ruled it out, but nothing here is worth a change of engine.

- **For Jolt:** none of the four Rapier faults replayed here shows up in it. Three of them are already mended in our adapter. The fourth, the round cup on the round table, is open (AB-A-0437) and has a cheap cure. A ragdoll that isn't fully at rest after ten seconds is rarer on Jolt but not gone (1 fall of 20, against 7 on bare Rapier and none with our mend).
- **Against Jolt:** the only build that can run in Studio's window costs 3.5 times as much a step with everything moving and 11 times as much over ten seconds of a settling pile. The port would touch the adapter, every recorded run and every save.
- **The PRD's one trigger is weaker than written.** Rapier drives a powered ragdoll too, about as exactly as Jolt.

## Measured

**Determinism and saves** (`src/determinism.js`: the November level, 300 boxes, a motor door, a character; hashed every step)

| | Node (V8) | jsc (JavaScriptCore) |
|---|---|---|
| Hash over 600 steps | `56ea1548` | `56ea1548` |
| Same twice; saved at 300, replayed to 600 in a world built anew | yes; yes | yes; yes |

A Jolt save here is 110 KB and holds only what moves. The same bodies must be built first, in the same order. Rapier's holds the whole world.

**The faults Rapier has shown us** (`src/probes.js`)

| Fault | Rapier 0.21, bare | Our engine | Jolt |
|---|---|---|---|
| Sinks over 1 cm into a 40 m box floor (13 starting heights; AB-L-0347) | 5 of 13 | 0 | 0 |
| The same on a 400 m floor | 13 of 13 | 0 | 0 |
| Lifted by a thin shut door (272 tries; AB-A-0423) | 1, by 39 cm | 0 | 0 |
| Shoves a parked 900 kg van, from behind / from the side (AB-A-0434) | 140 / 81 cm | 3.9 / 2.5 cm | 0.5 / 0.3 cm |
| Round cup 6 cm high, set exactly on a round table, falls through (AB-A-0437) | 49 of 60 | **49 of 60** | 0 of 60 |
| Real steps of 10, 18 and 30 cm climbed, 50 cm not | yes | yes | yes |
| 9 kg crate, walked at for three seconds | 173 cm, goes along | 173 cm, goes along | 372 cm, is kicked ahead |

A gap of 0.1 mm under the cup cures it on Rapier (0 of 60). Studio's Scenes already leaves one.

**Ragdolls** (`src/ragdoll.js`: the engine's 11 parts, joints and limits on a plain 1.6 m figure)

| | Rapier, bare | Our engine | Jolt |
|---|---|---|---|
| 20 falls: fully at rest after 10 s | 13 | 20 | 19 |
| Powered, hips held, 8 Hz motors: mean / worst degrees off the pose | 3.6 / 8.0 | not built | 3.2 / 6.4 |
| The same, following a wave | 3.5 / 13.8 | not built | 3.2 / 10.0 |
| Powered, 4 Hz motors, held pose | 13.7 / 23.9 | not built | 11.1 / 20.3 |

Rapier's are position motors on each axis through the raw joint set, which the adapter already uses for limits.

**Cost of a step** (Node, 300 boxes, best of 7 alternating rounds, M5 Max)

| | Our engine | Jolt | Jolt, sleeping below 0.3 m/s (its default is 0.03) |
|---|---|---|---|
| First second, all awake | 0.275 ms | 0.957 ms | 0.954 ms |
| Mean of ten seconds | 0.106 ms | 1.206 ms | 0.859 ms |
| Boxes still awake at the end | 0 | 208 | 158 |

The Mac was busy with another session's tests (load 11 to 18), so read the ratios, not the milliseconds. The first-second ratio agrees with November's (0.90 against 0.33 ms in WKWebView).

**Size:** Jolt 3.2 MB (0.91 MB gzipped), Rapier 4.4 MB (1.66 MB gzipped).

## Read, not measured

- **Threads.** Jolt's quick build needs `SharedArrayBuffer`. Studio serves its pages from `vrmx-studio://` (`StageHost.swift:41`), and November found it missing on such a scheme.
- **The cross-platform build.** npm's build isn't compiled with `CROSS_PLATFORM_DETERMINISTIC`. It matched here because both engines run the same WASM. Matching a native Jolt would need our own emscripten build; upstream puts the cost at about 8 %.
- **What a port meets.** `world.js` (496 lines); eight places in item, mcp, nav and render that reach past the adapter; sensors and friction belong to a body in Jolt and to a collider in our adapter; memory freed by hand. Recorded runs, their hashes and existing saves would all have to be made again.
- **Only in Jolt:** tracked vehicles, motorcycles, buoyancy, a ready-made ragdoll class.

## Not tried

WKWebView itself (its engine's shell stood in), iPhone and Intel, a swing door pushed open by Jolt's character, driving, cloth (the engine uses neither engine's), loading a save after bodies have come and gone.

## When to look again

Hundreds of bodies awake at once in a real scene, with pages served over loopback; tanks, motorcycles or floating things; or a Rapier fault we can't mend in the adapter.

## Run it

```bash
npm install --ignore-scripts
node run-node.mjs                       # the gate, V8
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m run-jsc.js
node run-probe.mjs door jolt            # sink | door | steps | push | cup | lid, on rapier | engine | jolt
node run-ragdoll.mjs powered jolt       # falls | powered
node run-timing.mjs 7
```

`@vrmxg/*` comes from the main checkout's `node_modules` above this worktree. Raw output is in `results/`.

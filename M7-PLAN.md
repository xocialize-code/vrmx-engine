# VRMXG M7 plan: worlds you can make

**Approved by the operator 2026-11-29** (AB-P-0021: tasks AB-T-0677, 0711, 0676, 0674, 0712, 0675, 0713, 0714 and
0715; decision AB-D-0309). The operator took the recommended position on each decision as it stands, and none of the
optional items in "In or out" is in M7.

**Changed 2026-12-24 (AB-A-0427, decision AB-D-0349, the operator's of 2026-12-23): W0 and W2 are not built here.** The 3D
Builder in VRMX Studio makes building pieces (walls with openings and frames, stairs, railings, arches, columns, roofs)
and props, with their collision shapes, as ordinary `.vrmxi` items, which this engine loads as they are. So AB-T-0677 and
AB-T-0676 are closed, and points 1 and 3 below fall away with them. **Open, and the operator's to decide:** where the
pieces for W1, W6 and W7 come from. W1 placed and re-made generated pieces, so it is a different piece of work with
finished items: placing them on a grid. The bookshop (W6) and an agent's room (W7) need a set of pieces that may be in
this public repository. W3 (decimation), W4 (the `LOD` node) and W5 (the overlap check) need neither and stand as they are.

*M7 builds on M6 (done 2026-11-27 by the operator's call: [acceptance/](acceptance/README.md), "Result: M6's
acceptance", receipts AB-R-1200 to 1211), which made games others can build. They can build them only in the places we
already have: the cafe, its back room and the park. M6 left a new set out as content work outside the plan (its
decision 8). Making a place still means writing a generator script that puts boxes through `writeGLB`, or sending a
prop through TRELLIS, which our own settings cap at 40,000 faces. M7 closes that gap.*

*Where the plan's facts come from:*
- *the PRD's M7 row and feature map (§5.3, §5.19);*
- *the mesheditor review (`research/mesheditor-review.md`) and its four open tasks, AB-T-0674 to 0677;*
- *M6's carried checks and the 38 tasks open on 2026-11-29;*
- *a look at the repository on 2026-11-29 (below).*

*The theme is the PRD's proposal. The new place, the decisions and the in-or-out list were this draft's proposals; the
operator approved them as written.*

## What M7 is done looking like

M7 is finished when **someone can make a new place in the editor (its walls, doorways, stairs and roof, and the props
that fill it) without writing a script or leaving the editor, and the place draws at 60 frames a second, has no
flickering surfaces, and holds a playable level.**

1. **Building pieces.** A generator in `@vrmxg/model` makes:
   - walls with openings (rectangular, arched or round, each with an optional frame), a plinth and a cornice;
   - arches, columns, stairs and roofs.

   Each piece is a GLB with its colliders (`KHR_physics_rigid_bodies` and `KHR_implicit_shapes`, as `door-frame.glb`
   has). A character walks up the stairs and through the doorways. The same parameters give the same bytes in Node and
   in the Mac editor (decision 3).
2. **Blockout in the editor.** A piece is added from the editor and its parameters are edited in the inspector, from
   the piece's schema. It snaps to a visible grid whose size can be set, and to the ends of other pieces, and it is
   re-made when its parameters change. Each edit is one undo step, and
   nothing is typed as JSON. Through MCP an agent does the same with the existing generic ops (decision 5).
3. **Rounder props from a part list.** A signed-distance generator turns a JSON list of parts into a welded GLB with
   vertex colours. A part is a shape combined by union, subtract or intersect, with a smooth blend, mirroring and a
   colour. The starter item pack's box-and-cylinder props are remade with it, and every file has a `LICENCES.md`
   row.
4. **Imported props are made light.** A content tool decimates a prop part by part:
   - parts under a minimum face count are left alone;
   - after each run it checks the bounds, the face count and that every position is finite, retries once gentler, then
     restores the original;
   - it refuses a `.vrm` or `.vrma`.

   A decimated TRELLIS prop meets a triangle target, and a person judges it in a hand test against stills of the
   original from fixed cameras. Its texture bytes are a separate question (below), because they are 49 to 63 % of
   each file.
5. **A `LOD` node.** The PRD's P1 `LOD` node shows one of a model's levels by its distance from the camera:
   - the level is a pure function of the frame's camera and the node's pose, so scrubbing equals export;
   - it carries no hysteresis or other state from earlier frames;
   - colliders always come from the base level, and nothing about the level choice reaches the simulation.

   The decimation tool writes the levels. A test moves the camera through a level change and compares the scrubbed
   frames with the exported ones.
6. **Flicker is found before anyone sees it.** A coplanar-overlap check reports overlapping near-coplanar faces from
   `game op=validate` and the content tools' checks. Each report names the meshes, the faces, a severity and a fix.
   The sample's sets and the new place report none, or a listed few the operator accepts.
7. **A new place is built in the editor.** An AppProbe scenario builds the new place (the bookshop, below) in the Mac
   editor, from New Project or an open project:
   - its shell is made from building pieces;
   - it is furnished with part-list props and at least one decimated prop with levels.

   The saved scenes and generated files equal the committed ones, on WebGPU and on WebGL.
8. **It holds a level.** A level set in the new place plays in the game app. A recorded session replays exactly in
   Node, Chromium and WKWebView on both backends, and the level holds 60 frames a second at 1080p on the M5 Max.
9. **Agents can make a place too.** An agent session blocks out a room through MCP (pieces, their parameters, a
   validate that reports no overlaps), with the tool list still under its 2,000- and 2,200-token limits.
10. **The guide covers it.** `docs/guide/` gains a chapter on making a place, and a scenario follows it in the Mac
    editor. Deploying the site stays the operator's step.
11. **M0 to M6 still hold**, on both backends, at the M7 commit. The Rush and After Hours logs are re-recorded on M7's
    build, as a named step of the acceptance, and replay exactly. The canonical matrix follows decision 1.

**The new place** (approved with the plan): **the corner bookshop next door to the cafe.** It has two
floors joined by stairs, arched doorways, columns and a pitched roof. Shelves, a reading lamp, stacked books and a
counter are made from part lists, and a decimated armchair or globe carries its levels. After Hours gains a level
there: Mira returns a book a customer left in the cafe, and has to find the shelf it came from. That reuses After
Hours' `shelf` behaviour, so the work stays on the place and not on new game code.

## What exists already, and what doesn't

| Need | State on 2026-11-29 |
|---|---|
| Making a set | Generator scripts per set (`content/sample/tools/make-*.mjs`) through `@vrmxg/model`'s `writeGLB`, which writes boxes with flat PBR colours and KHR colliders and triggers. Not a general exporter |
| Building pieces | None. The PRD lists "blockout primitives and a tile/grid layout tool" as P2 (§5.3) |
| Starter props | 17 VRMXI items: 13 made of boxes and cylinders by `content/starter/tools/glb.mjs`, an empty spawn marker, and a sword, an axe and a hammer from mesh2motion's CC0 meshes (`make-items.mjs`) |
| Imported props | Five TRELLIS props in `content/sample/props/` (`generate-prop.mjs`, `generate-park.mjs`, with `max_faces: 40000`), 35,068 to 39,782 triangles each. Images are 1.19 to 2.46 MB of each 2.45 to 4.95 MB file, 49 to 63 % |
| Where they are drawn | The espresso machine is in `cafe.vrmxs` and its five variants, in all five sequences (which load `cafe.vrmxs`) and in the Morning Rush's four scenes. So the canonical matrix draws it, in the playground's checks and in the film exports. It is also in the game app's test fixture (`apps/game/test/fixtures/game/`), in `acceptance/m6/saves.mjs` and in the hand tests' level results. The bench, planter, lamp and vending machine are in `park.vrmxs` |
| Decimation | None. three r187 ships meshoptimizer's simplifier (`examples/jsm/libs/meshopt_simplifier.module.js`), which `SimplifyModifier` uses. Nothing in the engine calls it yet |
| `LOD` node, instancing | Neither is built (PRD §5.3, both P1) |
| Generated colliders | A Model's `trimesh` and `convex` modes are reported as skipped, as they have been since M0 (`engine/packages/model/src/library.js:4`) |
| Coplanar-overlap check | None |
| Grid snapping | The move gizmo snaps to 0.25 m (15° for rotation, 0.1 for scale), on by default with a toolbar toggle (`apps/editor/src/host.js`), and shape handles snap their sizes (`apps/editor/src/viewport/shapes.js`). There is no visible grid, no grid size to set, and no snapping one piece to another |
| MCP's tool list | 21 tools at about 1,958 tokens headless, 22 at about 2,087 in the editor, against limits of 2,000 and 2,200 (`engine/packages/mcp/test/mcp.test.mjs`) |
| Agent building rules | In the `vrmxg` skill since M6 W8 (AB-T-0678) |

## Shape of the code

| Piece | Where | New or changed |
|---|---|---|
| Building-piece generator: parameters to geometry and colliders to GLB bytes, portable maths | `engine/packages/model` | New |
| A piece in a scene: its parameters, re-made on change; a visible grid with a size, and piece-to-piece snapping | `engine/packages/registry`, `model`, `editor-core`, `apps/editor` | Changed |
| Signed-distance part list and surface-nets mesher | `@vrmxg/model`, so the editor makes them too (decision 3), with the starter pack's remakes driven from `content/starter/tools/` | New |
| Decimation with a per-part guard; LOD levels | `engine/packages/model`, `content/sample/tools/` | New |
| The `LOD` node | `engine/packages/registry`, `model`, `render` | New |
| Coplanar-overlap check, ported under Apache-2.0 | `engine/packages/model`, `mcp` | New |
| The new place and its level | `content/sample/bookshop/`, `content/sample/after-hours/` | New |
| The guide's chapter | `docs/guide/` | New |

## Workstreams

Sizes are rough: S about a day, M a few days, L a week or more.

| # | Workstream | Size | Needs | Task | What |
|---|---|---|---|---|---|
| W0 | **Building pieces** | M | none | AB-T-0677 | The generator in `@vrmxg/model`: walls with openings (earcut through three's `Shape` with holes and `ExtrudeGeometry`), arches, columns, stairs and roofs, mouldings from profiles; box colliders for walls, steps and columns. `dmath`, no `**`, and the same bytes in V8 and JSC, because the editor makes them too (decision 3) |
| W1 | **Blockout in the editor** | L | W0 | AB-T-0711 | A piece node or a piece kind of Model (decision 2): its parameters in the inspector from its schema; re-made on change into a project file; a visible grid with a size you set, and pieces that snap to each other's ends; one undo step each; MCP through `describe` and the generic ops |
| W2 | **Part-list props** | M | none | AB-T-0676 | The signed-distance part list and a surface-nets mesher, written fresh from the published formulas (no port of mesheditor's file: its credits name no licence, and their terms weren't checked); welded GLBs with vertex colours; the starter item pack's props remade |
| W3 | **Decimation and levels** | M | none | AB-T-0674 | The guard around three's meshopt simplifier (per part, small parts kept, bounds, face-count and finite checks, one gentler retry, then the original); refuses VRM; levels written for the `LOD` node; a prop's texture size as a separate step (open question). Applies to new or copied props only (decision 1) |
| W4 | **The `LOD` node** | M | W3 | AB-T-0712 | Levels by camera distance as a pure function of the frame; colliders from the base level; frame hashes and scrub-equals-export checked with a level change on screen |
| W5 | **Coplanar-overlap check** | M | none | AB-T-0675 | mesheditor's `detectZFighting` ported to plain arrays, with the Apache-2.0 text beside it and our changes marked; reported by `game op=validate` within MCP's budget and by the content tools' checks; the sample's sets checked |
| W6 | **The new place** | L | W0–W5 | AB-T-0713 | The bookshop built in the Mac editor by an AppProbe scenario; After Hours' bookshop level; its recorded sessions replayed in three runtimes on both backends; 60 fps at 1080p |
| W7 | **Agents and the guide** | S | W1, W2, W5 | AB-T-0714 | An agent session blocks out a room; the skill's building rules extended to pieces and part lists; the guide's chapter and its scenario |
| W8 | **M7 acceptance** | S | all | AB-T-0715 | The eleven checks above; the Rush and After Hours logs re-recorded on M7's build, and a CI warning (not a failure) when the committed logs' build id differs from the current build; M0 to M6 re-run on both backends |

```
W0 pieces ───────► W1 blockout ──┬─► W6 the new place ──────┐
W2 part-list props ──────────────┤                           │
W3 decimation ───► W4 LOD node ──┤                           ├─► W8 acceptance
W5 overlap check ────────────────┘                           │
W1, W2, W5 ──────► W7 agents and guide ──────────────────────┤
carried M6 work the operator puts in ────────────────────────┘
```

Four streams can start at once: W0, W2, W3 and W5. W1 and W4 both touch the registry and `@vrmxg/model`, so they keep
to separate files or run one after the other.

## In or out: the operator's choices

The four mesheditor tasks are M7's core. These sit next to it and were listed so the operator could choose. On
approval (2026-11-29) none was put in: each stays an open task or a PRD row, and the operator can put one in later.

| Item | Why it's near M7 | Size |
|---|---|---|
| AB-T-0653: templates carry the starter content, with its `LICENCES.md` rows merged in | M6's check 1, carried. W2 remakes the starter props anyway | S |
| AB-T-0679: a HUD-only re-export refuses earlier saves | M6's check 7, carried. Unrelated to places | S |
| AB-T-0664 and AB-T-0665: hold a new world's first draw until warm-up; the cold first WebGPU frame | Nearest to M6's scene-change frame drops (5-second windows at 47 to 68 fps, worst frame 210.5 ms). A level in a new place adds a scene change. LOD doesn't address them | M |
| AB-T-0672: the editor's Play has no game service | Building a level in the editor means playing its rules there | M |
| AB-T-0670, 0671, 0673: a module added while open, a hidden emitter, prop-path pollution | Small editor gaps from M6 | S each |
| Generated colliders: a Model's `trimesh` and `convex` modes | Skipped since M0. An imported set with no KHR colliders has no collision today. Pieces bring their own | M |
| The grid layout tool (PRD §5.3, P2) | Pieces on a grid are most of it; a tile palette would be more | M |
| Instanced and batched mesh nodes (PRD §5.3, P1) | Shelves of books and repeated columns are the case for them | M |
| Texture size for imported props (KTX2, PRD §5.19, P1) | 49 to 63 % of each TRELLIS prop's bytes are images | M |
| AB-T-0628: props that carry a project file path typed as asset references | A piece's file and a prop's levels are file paths too | S |
| AB-T-0669: Export Game leaves out a root `behaviours.js` that game.json doesn't name | A new level's behaviours have to reach the build | S |

Carried, as in M6:
- AB-T-0666 (the canonical matrix's single odd WebGPU loads), AB-T-0511 (the base Mac), AB-T-0642 (a real gamepad and
  VoiceOver);
- AB-T-0640, AB-T-0680, AB-T-0557, AB-T-0591, AB-T-0596, AB-T-0610, AB-T-0556;
- the editor's and character layers' small gaps AB-T-0632 to 0635 and AB-T-0663, project-module import AB-T-0654,
  `tree.detached` AB-T-0655, picked up where a workstream touches the same files;
- AB-T-0681 (PR 74's old screenshots), the operator's step;
- the rollback gaps AB-T-0657 to 0659, the XR findings AB-T-0660 to 0662, and the asks owed to other areas.

## Decisions (AB-D-0309)

Approved 2026-11-29: the operator took the recommended position on each (marked "taken" where there was a choice).
1. **The canonical matrix and the cafe's props.** The espresso machine is in the scene the canonical matrix draws (its
   playground checks and its film exports), in the game app's test fixture, in M6's saves acceptance and in the Rush.
   The canonical digests are never re-blessed, and a changed prop also changes saves' asset fingerprints. Either:
   - **decimate new and copied props only** (taken): the cafe and the park keep their TRELLIS props, and the
     bookshop uses decimated copies with levels. The cafe's props are swapped later, with a baseline the operator
     authorises then; or
   - **decimate in place**, with a new canonical baseline the operator authorises at M7's acceptance.
2. **A piece in a scene** is either:
   - **a file the editor makes** (taken): the scene names a GLB, and the piece's parameters live beside it.
     Loading a scene runs no generator, so the runtime and the save fingerprint see only files; or
   - **a node that builds its geometry and colliders at load**, which puts the generator inside the determinism
     boundary.
3. **Who makes pieces and part-list props.** Either:
   - **the editor makes them too** (taken): the generators use `dmath` and no `**`, and byte equality between
     Node and the Mac editor is part of checks 1 and 7. `writeGLB` uses `Math.pow` today (`glb.js:8`, marked "content
     tool, not simulation"), so if pieces are written through it, that path moves to `dmath` too; or
   - **Node content tools only**: then the editor places what a tool made and can't edit a piece's parameters, which
     makes blockout much weaker.
4. **Decimation and LOD stay off characters.** No `.vrm` or `.vrma` is decimated or given levels. VRMXW wearables and
   VRMXI items with skins wait.
5. **No new MCP tool.** Pieces go through `describe` and the generic ops. The overlap check rides on
   `game op=validate`. Anything that needs a new op makes room in the token budget first.
6. **Licences.** The overlap check is ported with the Apache-2.0 text beside it and our changes marked. The part-list
   generator and the building pieces are written fresh. No mesheditor assets are taken. Every generated file gets a
   `LICENCES.md` row.

## Open questions that don't block M7's start

- **How "looks the same" is judged after decimation.** The plan has a person look at fixed-camera stills in
  the hand test, with a pixel-difference number recorded beside it but not used as a gate. A judge model never fails a
  row.
- **Textures.** Decimation cuts triangles, not bytes: 49 to 63 % of each TRELLIS prop's file is images. KTX2 is in
  the in-or-out list.
- **Touch and the iPhone**, terrain, lightmaps (xatlas), localisation and visual scripting stay out of M7.
- **Networking and XR.** The spikes have verdicts (lockstep now, rollback after AB-T-0657 to 0659; no WebXR in
  WKWebView). Neither is in M7; whether either becomes a later workstream is still open.

## Risks

| Risk | Effect | Handling |
|---|---|---|
| A generator writes different bytes in V8 and JSC | The editor's saved place differs from Node's; replays and the save fingerprint split | `dmath`, no `**`, and a test that compares the bytes from both runtimes (decision 3) |
| Decimation changes what's drawn in canonical cells | The matrix fails, and re-blessing is against the rules; fixtures and saves' fingerprints change | Decision 1: copies only, or a baseline the operator authorises |
| A decimated prop looks wrong | A prop breaks up or loses its details | The per-part guard and rollback, small parts kept, a person's look in the hand test |
| LOD switching breaks exact export | Scrubbed frames differ from exported ones | The level is a pure function of the frame; check 5 tests a level change on screen |
| Content changes force re-recording | The Rush and After Hours logs stop replaying mid-milestone | Re-recording is a named step of W8. CI doesn't notice a changed build today, so W8 adds a warning, not a failure, when the committed logs' build id differs from the current build |
| The editor work has no natural end again | M7 becomes a modelling tool | Checks 2 and 7 are the limit: what the bookshop's scenario needs. Mesh editing stays out (the mesheditor review's verdict) |
| The overlap check reports too much on existing sets | Validate becomes noise agents ignore | Tolerances set on the sample's sets first; a listed few accepted by the operator |

## Where things come from

| Piece | Source |
|---|---|
| The four candidates and their sizes | `research/mesheditor-review.md`, approved 2026-11-26 (AB-T-0674 to 0677) |
| Decimation | three r187's `meshopt_simplifier.module.js` (meshoptimizer, MIT); the guard's design from mesheditor's `ModelCompressor.ts` |
| Building pieces | mesheditor's `architecture.ts` parameter shapes; three's `Shape`, `ExtrudeGeometry` |
| Signed-distance shapes | Published distance formulas and the surface-nets algorithm, written fresh |
| Coplanar-overlap check | mesheditor's `zFightingDetector.ts` (Apache-2.0) |
| The editor, inspector, AppProbe scenarios | M5 W4 to W6 and M6 W1, W3 (`editor-ui`, `editor-core`, `apps/editor`) |
| After Hours and its `shelf` behaviour | M6 W10 (`content/sample/after-hours/`) |

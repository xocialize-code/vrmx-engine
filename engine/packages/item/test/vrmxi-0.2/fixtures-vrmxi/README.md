# Game item fixtures (VRMXI)

Test files for the game item format ([`VRMXI-base-draft.md`](../VRMXI-base-draft.md)): one valid item of each M1
type, and files a reader must refuse, each breaking one rule of [VRMXI §13](../VRMXI-base-draft.md#13-checks).
[`expected.json`](expected.json) says, for every file, what it is, the sections it covers, and what a checker
reports. It has the same form as [`fixtures/expected.json`](../fixtures/expected.json).

**Why a folder of their own.** The reference library regenerates `fixtures/` and compares it with this repository
byte for byte, and it doesn't read VRMXI yet. These files are made here instead, by
[`tools/make-vrmxi-fixtures/make.mjs`](../tools/make-vrmxi-fixtures/make.mjs), and kept apart until the library
writes them too ([VRMXI §16](../VRMXI-base-draft.md#16-open-questions), Q7).

**Made here, from simple shapes.** The models are boxes made by the script, with colliders and sensors in
`KHR_physics_rigid_bodies` and `KHR_implicit_shapes` as VRMXG's physics reads them, and glTF animations for the parts
that move. The two takeable pickups embed wearables from [`fixtures/items/`](../fixtures/items/), byte for byte: the
sword (`states-pinned.vrmxw`) and the restricted hat (`restricted.vrmxw`). Nothing else is third-party art.

**Repeatable.** Ids and times are fixed, ZIP timestamps are zeroed and every entry is stored, so running the script
again gives the same bytes. `--check` builds everything in memory and fails if a committed file differs.

**Loadable.** Every valid item's `model.glb` loads in three.js's `GLTFLoader`, animations included, and VRMXG's own
physics reader (`@vrmxg/physics`, `khr.js`) finds its colliders and sensors with nothing skipped. The bodies follow
`KHR_physics_rigid_bodies`: a collider on a node under a node with `motion` belongs to that body (the door's leaf,
the chest's lid, the switch's lever).

**Size.** About 196 KB in all, kept in Git LFS: the valid items 47 KB, the invalid ones 150 KB.

**Licence.** The models are under the VRM Public License 1.0, as the other fixtures are, and each file's `meta` says
what it allows; `expected.json` and this README are under CC-BY-4.0 ([`LICENSE.md`](../LICENSE.md)).

```
node tools/make-vrmxi-fixtures/make.mjs --check          # the files are what the script makes
node tools/check/vrmxa-spec.mjs fixtures --dir fixtures-vrmxi
node tools/check/vrmxa-spec.mjs validate fixtures-vrmxi/items/door.vrmxi
```

## Valid files

Each passes with nothing to report: no error and no warning.

| File | Bytes | What it is | Covers |
|---|---|---|---|
| `items/door.vrmxi` | 9,170 | a door: a fixed frame of three box colliders, a dynamic leaf held by a hinge with limits and a position motor, closed, open and locked states that set the motor's target, open and close verbs offered by state, a reach sensor with a collision filter | VRMXI §2, §5.1, §6, §7, §8 |
| `items/chest.vrmxi` | 7,639 | a loot chest (container): a kinematic lid moved by the model's own LidOpen and LidClose animations, a glow mesh shown only while closed, an open verb that moves to open and makes the character face the chest | VRMXI §2, §5.1, §7, §7.1, §8 |
| `items/sword-pickup.vrmxi` | 8,521 | a sword lying on a counter (pickup), takeable: a dynamic body with a box and a capsule collider, a sphere sensor, take, and `fixtures/items/states-pinned.vrmxw` embedded byte for byte as `wearable.vrmxw`, put on held; its terms the same as the wearable's | VRMXI §2, §9, §11; AB-D-0252 |
| `items/key-pickup.vrmxi` | 4,802 | a key (pickup) that is not takeable: take puts it in the game's own inventory, so it carries no VRMXW | VRMXI §9 rule 2, I13 |
| `items/switch.vrmxi` | 8,244 | a light switch: a kinematic lever with a capsule collider, FlipOn and FlipOff animations played by the off and on states, lamp meshes shown by state, use verbs offered by state | VRMXI §2, §7, §7.1, §8 |
| `items/stool.vrmxi` | 6,635 | a stool (seat): a dynamic body of cylinder colliders, one seat point with its exit, a sit verb that brings the character to the exit point first | VRMXI §2, §8, §8.2 |
| `items/spawn.vrmxi` | 1,503 | a player start (spawnPoint): one node, no mesh, no collider, no verbs | VRMXI §2, §8.3 |

Not covered yet: a state's `morphs` (VRMXW's `states-shown.vrmxw` covers `show`; no fixture here has morph targets),
`loop`, `sensors` per state, a slider or fixed joint, and `madeWith`.

## Invalid files

Each breaks one rule and must be refused. Each is made from one of the valid items above, with one change, so it
fails only for its own rule. The last column lists the codes `tools/check` reports.

| File | Bytes | Breaks | Section | `tools/check` reports |
|---|---|---|---|---|
| `invalid/without-licence.vrmxi` | 8,819 | meta is present with authors and licenseUrl | VRMXI §11, §13 Licence | schema.vrmxi |
| `invalid/takeable-without-wearable.vrmxi` | 5,060 | a takeable item embeds its VRMXW, named in wearable | VRMXI §9 rule 1, I2, §13 Takeable | schema.vrmxi |
| `invalid/not-takeable-with-wearable.vrmxi` | 8,319 | an item that can't be taken carries no VRMXW | VRMXI §9 rule 2, I2, §13 Takeable | vrmxi.wearable |
| `invalid/plane-collider.vrmxi` | 9,338 | colliders and sensors use a box, sphere, capsule or cylinder: no plane | VRMXI §5.2, I6, §13 Shapes | vrmxi.shape |
| `invalid/tapered-capsule.vrmxi` | 8,240 | a capsule's two radii are equal (no tapered shapes in version 1) | VRMXI §5.2, I6, §13 Shapes | vrmxi.shape |
| `invalid/wearable-hash.vrmxi` | 8,521 | the wearable's SHA-256 is wearable.sha256 | VRMXI §9, §13 Wearable | vrmxi.wearable |
| `invalid/wearable-not-valid.vrmxi` | 8,903 | the embedded wearable is a valid .vrmxw (here: it has no meta) | VRMXI §9 rule 1, §13 Wearable; VRMXW §13 Licence | schema.item |
| `invalid/looser-than-wearable.vrmxi` | 8,697 | a takeable item's permissions are no looser than its wearable's | VRMXI §9 rule 7, I15, §13 Licence | vrmxi.licence |
| `invalid/joint-body-kinematic.vrmxi` | 9,190 | a joint's body is a node with a dynamic body | VRMXI §6, §13 Joints | vrmxi.joint |
| `invalid/state-target-outside-limits.vrmxi` | 9,170 | a state's joint target is within the joint's limits | VRMXI §7, §13 States | vrmxi.state |
| `invalid/verb-unknown-state.vrmxi` | 9,170 | a verb's to is a state of the item | VRMXI §8, §13 Verbs | vrmxi.verb |
| `invalid/animated-collider-fixed.vrmxi` | 7,555 | every animated node with a collider under it is in a kinematic body | VRMXI §5.1, §13 Bodies | vrmxi.body |
| `invalid/node-name-twice.vrmxi` | 9,170 | node names are unique within the model | VRMXI §5, I8, §13 Model | vrmxi.nodes |
| `invalid/door-without-open.vrmxi` | 8,875 | a door offers open | VRMXI §2, §13 Type | vrmxi.type |
| `invalid/seat-without-seat.vrmxi` | 6,533 | a seat says where a character sits (seat) | VRMXI §2, §8.2 | schema.vrmxi |
| `invalid/unknown-type.vrmxi` | 7,637 | type is one of §2's or an x-<vendor>.<name> | VRMXI §2, §13 Type | schema.vrmxi |
| `invalid/version-newer.vrmxi` | 8,244 | a game item format newer than the reader knows is refused | VRMXI §13 Manifest | schema.vrmxi |
| `invalid/manifest-not-first.vrmxi` | 6,635 | vrmxi.json is the first entry | VRMXI §3, §13 Container | container.manifest-first |
| `invalid/model-is-a-vrm.vrmxi` | 1,583 | the model is a glTF 2.0 GLB with no VRMC_vrm | VRMXI §5, §13 Model | vrmxi.model |

`invalid/wearable-not-valid.vrmxi` embeds `fixtures/invalid/item-without-licence.vrmxw`: the embedded wearable's own
findings are reported under VRMXW's codes, prefixed with `wearable.vrmxw →`.

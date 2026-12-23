# @vrmxg/closet

M1 W4 (AB-T-0516). The closet at run time: what a character wears changes during play, through vrmxa-core's closet
protocol (CLOSET.md §5) on the character's own `.vrmxa` bundle. Taking a `.vrmxw` that lies in the world
(VRMX-I §9, its world form) puts the file into the closet byte for byte, and on her.

```js
import { installCloset } from '@vrmxg/closet';
import * as closet from '@xocialize/vrmxa-core/closet';
const wardrobe = installCloset(tree, { vrmxaCore, closet, spec });   // spec: spec.vrm's bytes, needed for redraws
await chars.prepare(doc); await wardrobe.prepare(doc);              // after the character library, before instantiate
tree.instantiate(doc); await wardrobe.showWorn();
wardrobe.take(mira, sword, { to: 'held' }); // what interact's `take` calls for a wearable: `to` is the verb's
wardrobe.setItemState(mira, swordId, 'stowed');
wardrobe.unequip(mira, topId);           // a look change: the body swaps 30 steps later
wardrobe.applyOutfit(mira, outfitId);    // CLOSET.md §5.5; on the step if only pinned items change
```

The closet's operations are asynchronous and the simulation steps synchronously, so the work is split by what changes:

| Change | On the step | Afterwards (not simulation) |
|---|---|---|
| A pinned item (VRMXW `pin`: a sword held or stowed) put on, moved between states or taken off; an outfit that only changes pinned items | The item's tags and its state's join or leave the character's equipped tags; its animation slots follow at once (the Short sword held: the sword idle), and so do the fingers that close on it (`attach.fingers`, `CharacterNode.setWornItems`) | The bundle is updated, one operation at a time per character; the item's model hangs on its state's bone as presentation (`userData.presentation`: no snapshot, no hash, no interpolation) |
| An item that changes the look (worn on the body), or an outfit that changes one | Exactly `latency` steps later (30), the redrawn body is swapped in (`CharacterNode.swapVRM`) with the new tags. If the redraw isn't ready, that step is held: `tree.step()` returns false, live play hitches, scripts `await tree.settle()` | The bundle is updated, avatar.vrm redrawn (`redrawAvatar`) and parsed |

What can be worn together is vrmx-core's rule, not a copy of it (its closet's `itemsClash`, VRMX-A §7.2): by slot, by
type (legwear and trousers take each other's place; legwear stays on under a skirt or a dress) and, in `tops`, by layer
(one top per layer). An outfit changes the clothes; what is worn with the hair (`origin.withHair`) stays. The service
refuses a closet module without these rules: use vrmx-core at the commit `vrmxa-core.json` pins, or later.

Changes may overlap. One asked for while a redraw is pending starts from what that redraw will leave, and a pinned
item's change shows at once and stays after it. So `wornBy()` is always what the closet says is worn, in its order,
once everything asked for has landed. That order is part of the look: vrmx-core draws the clothes, and adds the bones of
those that swing, in it.

Every look change redraws the whole body from Spec and the bundle, not from the saved `avatar.vrm`'s pictures. So skin that
`avatar.vrm` hides under a garment (VRMX-A §5.2, `extras.vrmxaHidden`) is back when the garment comes off. The redraw
also fits and orders the clothes, and builds a garment again from its outfit recipe where vrmx-core's fitting says to:
the engine does none of that itself.

A pinned item drawn into the current body (vrmxa-core draws it under its bone, nodes marked `extras.vrmxaFit.item`) is
shown as drawn while it stays in that state; otherwise the drawn copy is hidden and a copy from its model.glb hangs on
the new bone (without the character's fine-tuning until the next redraw).

The swap keeps everything that isn't the body: controller, locomotion graph, facing, look target, equipped tags. The
new body's springs start at rest and its expressions at zero, the same in every run.

The closet holds one copy of an item (CLOSET.md §5.11). Taking one she already has puts hers on, unless the one found
is a newer revision, which updates hers. One fitted to another base is refused, since moving it is the closet app's work
(`takes(actor, item)` says so beforehand). A game that can't redraw (no `spec`) keeps found clothes as a spare: in the
closet, not worn.

Snapshots hold what is worn and what was taken. A restore brings the bundle back in line (what was taken is read again
from the Item it lay in the world as, worn or not) and re-hangs the models. Two limits in M1: a snapshot taken while a redraw is pending can't be restored, and
a snapshot can't restore onto a body with a different look (that needs an asynchronous restore).

Tests (`node --test test/`): Mira (vrmx-core's full fixture) takes the specification's short sword and holds it on
that step, with her idle changed; her own sword moves between its bones; taking off her top swaps the body on exactly
the scheduled step, the step held until the redraw is ready (152 ms headless on an M5 Max); a run with a take is
identical twice and restores from a snapshot after the take; a look change lands on the same step in two runs whose
redraws finish at different wall-clock times. `wearing.test.mjs` wears clothes made by vrmx-core's outfit builder: the
wearing rules, outfits, overlapping changes, hidden skin, and a skirt and a tail with springs and constraints of their
own (the same run twice, restored mid-run, put on during play, and a save loaded).

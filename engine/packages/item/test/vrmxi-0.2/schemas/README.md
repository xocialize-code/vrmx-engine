# Schemas

JSON Schema 2020-12 for every manifest and section document the drafts define
([OPEN-ISSUES](../OPEN-ISSUES.md) P2; VRMXA Avatar Studio PRD REF-4). They follow `VRMXA-base-draft.md` 0.35,
`VRMXW-base-draft.md` 0.17, `FITTING.md` 0.6 and `EDITS.md` version 7, including the details settled while they were
written (VRMXA D36, VRMXW W28, FITTING §12.3) and the appearance editors' layers (VRMXA D37, VRMXW W29). If a draft and a schema disagree, the draft wins and the schema is a bug.

| Schema | Checks | Drafts |
|---|---|---|
| [`vrmxa.schema.json`](vrmxa.schema.json) | the bundle manifest, `vrmxa.json` (bundle version 5) | VRMXA §4, §4.1, §5.1, §5.2 |
| [`vrmxa-edits.schema.json`](vrmxa-edits.schema.json) | the edit document, `appearance/edits.json` (versions 1 to 7) | EDITS.md |
| [`vrm-body-measurements.schema.json`](vrm-body-measurements.schema.json) | measurements: Spec's `spec.measurements.json` and a bundle's `appearance/measurements.json` | FITTING §4.5; VRMXA §6 |
| [`vrmxa-eyes.schema.json`](vrmxa-eyes.schema.json) | eye states and their layers over the six eye targets, `appearance/eyes/eyes.json` | VRMXA §6.0, §6.1 |
| [`vrmxa-mouth.schema.json`](vrmxa-mouth.schema.json) | mouth states, `appearance/mouth/mouth.json` | VRMXA §6.0, §6.2 |
| [`vrmxa-skin.schema.json`](vrmxa-skin.schema.json) | the skin's layers, `appearance/skin/skin.json` | VRMXA §6.0, §6.3 |
| [`vrmxa-closet.schema.json`](vrmxa-closet.schema.json) | the closet document, `closet/closet.json` | VRMXA §7.3–§7.5 |
| [`vrmxa-animations.schema.json`](vrmxa-animations.schema.json) | clips and sets, `animations/animations.json` | VRMXA §8 |
| [`vrmxa-motion-edit.schema.json`](vrmxa-motion-edit.schema.json) | a corrected clip's edit document: only its `format` and `version`, since its contents are the writing app's (OPEN-ISSUES G18) | VRMXA §8.4, D34 |
| [`vrmxa-voices.schema.json`](vrmxa-voices.schema.json) | voices, `voice/voices.json` | VRMXA §9 |
| [`vrmxa-word-timings.schema.json`](vrmxa-word-timings.schema.json) | a voice clip's word timings, for lip sync, `voice/clips/<sha12>.timings.json` | VRMXA §9.2, D40 |
| [`vrmxa-persona.schema.json`](vrmxa-persona.schema.json) | the core persona's exchange form (`format: vrmxa-persona`). In a bundle the persona is in `character.sqlite`, whose schema is the exact SQL of VRMXA §12 | VRMXA §10.1 |
| [`vrmxa-pieces.schema.json`](vrmxa-pieces.schema.json) | the pieces merged into `avatar.vrm`, the glTF root's `extras.vrmxaPieces`, and the terms of imported layers | VRMXA §5.2, §6.0, D33, D37 |
| [`vrmxa-hidden.schema.json`](vrmxa-hidden.schema.json) | skin hidden under worn items: a skin material's `extras.vrmxaHidden` in `avatar.vrm` | VRMXA §5.2, D37 |
| [`vrmxw.schema.json`](vrmxw.schema.json) | the item manifest, `vrmxw.json` (item format version 1) | VRMXW §4–§11 |
| [`vrmxi.schema.json`](vrmxi.schema.json) | the game item manifest, `vrmxi.json` (game item format version 1, a draft for review); findings are `schema.vrmxi` | VRMXI §4–§12 |
| [`vrmxa-bases.schema.json`](vrmxa-bases.schema.json) | the list of published bases, `assets/spec/bases.json` | VRMXA §5.1 |
| [`defs.schema.json`](defs.schema.json) | shared pieces: identifiers, hashes, times, tags, slots, item types, VRM 1.0's humanoid bones, the licence block, clips and sets, and the layers the appearance editors share (a layer, a fill, a layer's source, `baked.of`) | VRMXA §6.0 |

**Annotations.** Besides standard keywords, a node may carry three annotations, which validators ignore:

- `x-rule`: the rule, in plain words.
- `x-section`: where the drafts state it.
- `x-severity`: how a breach is reported. Absent means it is an error, and the file is refused. `warning` and `info`
  mark what a reader is told to accept and report, such as an edit value it clamps or a key it ignores
  ([EDITS §1](../EDITS.md#1-versions-and-reading-rules)).

`tools/check/lib/validate.js` reports each finding with the nearest of each annotation along the schema path it failed
on.

**What the schemas can't see.** A schema checks one document. Some rules span files and are checked beside the schemas
by [`tools/check`](../tools/check) and the reference library: a base is published, the closet's invariants C2 to C7, a
clip or picture is present with its hash, a set's clips are in `clips`, an item's sets require its own tags, and the
model rows of [VRMXW §13](../VRMXW-base-draft.md#13-checks).

**Ids.** Each schema's `$id` is
`https://github.com/xocialize-code/vrmxa-spec/raw/main/schemas/<file>`, an identifier the others refer to it by. The
schemas refer to one another by relative path, so load them all together.

**Unknown keys** are allowed almost everywhere: a writer keeps what it doesn't understand
([VRMXA §2](../VRMXA-base-draft.md#2-rules-that-apply-to-every-section) rule 5;
[VRMXW §4](../VRMXW-base-draft.md#4-manifest-vrmxwjson)). The edit document reports them as notes, as EDITS §1 asks.

**Validator.** `tools/check` uses [`@cfworker/json-schema`](https://github.com/cfworker/cfworker/tree/main/packages/json-schema)
4.1.1 (MIT), pinned exactly. It interprets schemas without generating code, so the same validator runs in Node and in a
browser page under a strict content security policy, where the reference app uses it.

**Licence.** The schemas are under CC-BY-4.0, with the specification's text; `tools/check` is under MIT
([`LICENSE.md`](../LICENSE.md)).

# VRMX-I 0.2 test files (frozen)

The engine implements VRMX-I 0.2 (then called VRMXI, `VRMXI-base-draft.md` 0.2): a takeable item, and a pickup that
embeds the wearable it gives. The specification has since moved to VRMX-I 0.3 (`../../../../../../vrmx-specification`),
where `takeable` is gone, a `.vrmxw` is taken straight from the world and no item embeds another. Until the engine
moves to 0.3 (bridge ask AB-A-0370), its item, closet and interaction tests read these files instead.

- **What:** `fixtures-vrmxi/`, `schemas/`, `tools/check/lib/` and `assets/spec/bases.json`, copied unchanged from
  `VRMXA_Specification` (xocialize-code/vrmxa-spec) at commit `bde6964` on 2026-12-02. Spec itself (`spec.vrm`) is
  read from `vrmx-specification`, where it is byte-identical. Never edit these files; delete the folder once the
  engine reads `vrmx-specification`'s `fixtures-vrmxi/`.
- **Licences, as in the specification's `LICENSE.md`:** the JSON in `schemas/`, `fixtures-vrmxi/expected.json`,
  `assets/spec/bases.json` and the README in `fixtures-vrmxi/` are CC-BY-4.0; the code in `tools/check/lib/` is MIT;
  the game items in `fixtures-vrmxi/` (`*.vrmxi`) are simple shapes made by the specification's generator, and two of
  them embed wearables made from Spec, so they are under the VRM Public License 1.0, as Spec is.

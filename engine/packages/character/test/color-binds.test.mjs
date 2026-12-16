// VRM colour binds on MToonNodeMaterial, WebGPU's MToon (3.5.5-vrmxg.2, AB-A-0386): every one of them used to be dropped
// at load. The specification's character has one, her blush in `love` (VRMX-A D45).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installPortableMath } from '@vrmxg/dmath';
import { MToonNodeMaterial } from '@pixiv/three-vrm/nodes';
import { VRMExpressionMaterialColorBind } from '@vrmxg/three-vrm';
import { Color } from 'three';
import { parseVRM } from '../src/index.js';
import { available, vrmxaCore } from './fixtures.mjs';

installPortableMath();
const FULL = new URL('../../../../../vrmx-specification/fixtures/characters/full.vrmxa', import.meta.url);

test('each kind of colour bind moves its property on MToonNodeMaterial, and back', () => {
  for (const [type, prop] of Object.entries({ color: 'color', emissionColor: 'emissive', shadeColor: 'shadeColorFactor', rimColor: 'parametricRimColorFactor', matcapColor: 'matcapFactor', outlineColor: 'outlineColorFactor' })) {
    const material = new MToonNodeMaterial(); material[prop].setRGB(0.2, 0.2, 0.2); material.opacity = 0.5;
    const bind = new VRMExpressionMaterialColorBind({ material, type, targetValue: new Color(1, 0.6, 0.2), targetAlpha: 1 });
    bind.applyWeight(0.5);
    assert.deepEqual(material[prop].toArray().map((v) => +v.toFixed(6)), [0.6, 0.4, 0.2], type);
    assert.equal(material.opacity, type === 'color' ? 0.75 : 0.5, `${type}: only \`color\` has an alpha`);
    bind.clearAppliedWeight();
    assert.deepEqual(material[prop].toArray().map((v) => +v.toFixed(6)), [0.2, 0.2, 0.2]);
    assert.equal(material.opacity, 0.5);
  }
});

test("the fixture's love raises her blush on the WebGPU material", { skip: !(available('core') && fs.existsSync(FULL)) && 'needs vrmx-core and vrmx-specification' }, async () => {
  const core = await vrmxaCore();
  const b = await core.readBundle(new Uint8Array(fs.readFileSync(FULL)));
  const vrm = await parseVRM(b.entries.get('avatar.vrm'), { stubTextures: true, mtoonMaterial: MToonNodeMaterial });
  let blush = null; vrm.scene.traverse((o) => { if (o.material?.userData?.vrmxaBlush) blush = o.material; });
  assert.ok(blush?.isMToonNodeMaterial);
  const rest = blush.opacity;
  vrm.expressionManager.setValue('love', 1); vrm.update(0);
  assert.ok(Math.abs(blush.opacity - 0.8) < 1e-9 && rest < 0.8, `${rest} → ${blush.opacity}`);
  vrm.expressionManager.setValue('love', 0); vrm.update(0);
  assert.equal(blush.opacity, rest);
});

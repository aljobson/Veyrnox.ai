import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { publicCapabilities } from '../lib/modelCapabilityContract.js';
import { toPublicModels } from '../lib/publicCatalog.js';
import { sourceDurationLimit } from '../app/veyrnox/_lib/modelPricing.js';

// UAT 22 Dec INFO-7: Create showed a "5s" duration chip on Auto Short (32s). The one 5 s unit is how it is priced,
// not how long it is, so the catalog carries a fixed label and Create shows that instead of the chip.
const ROW = { id: 'auto-short-32s', name: 'Auto Short (32s)', provider: 'veyrnox', provider_endpoint: 'auto-short:v1', modality: 'text-to-video', credits_5s: 110, gated_flag: false, active: true };

test('Auto Short is published with an "about 32s" label and still one 5 s priced unit', () => {
    const [model] = toPublicModels([ROW]);
    assert.equal(model.id, 'auto-short-32s');
    assert.equal(model.capabilities.presentation.fixedDurationLabel, 'about 32s');
    assert.deepEqual(model.durations, [5], 'the gateway and the price still see one 5 s unit');
    assert.equal(model.credits, 110);
    // The label is presentation only: it never enters the request payload as a provider pin.
    assert.deepEqual(capabilityFor('auto-short:v1').fixed, {});
    // useCatalog maps capabilities.presentation to model.presentation, which Create reads.
    assert.equal(sourceDurationLimit({ ...model, presentation: model.capabilities.presentation }), null);
});

test('records without their own label keep the pinned-duration rule', () => {
    const pinned = { kind: 'video', inputs: {}, media: {}, lengths: null, fixed: { duration: 8 } };
    assert.equal(publicCapabilities(pinned).presentation.fixedDurationLabel, '8s');
    const none = { kind: 'video', inputs: {}, media: {}, lengths: null, fixed: {} };
    assert.equal(publicCapabilities(none).presentation?.fixedDurationLabel, undefined);
    const blank = { ...none, presentation: { fixedDurationLabel: '  ' } };
    assert.equal(publicCapabilities(blank).presentation?.fixedDurationLabel, undefined);
});

test('Create hides the duration chip and shows the fixed label in More when the catalog has one', () => {
    const chips = readFileSync(new URL('../app/veyrnox/app/create/CreateChips.js', import.meta.url), 'utf8');
    const more = readFileSync(new URL('../app/veyrnox/app/create/CreateMorePanel.js', import.meta.url), 'utf8');
    const state = readFileSync(new URL('../app/veyrnox/app/create/useCreateState.js', import.meta.url), 'utf8');
    const catalog = readFileSync(new URL('../app/veyrnox/_lib/useCatalog.js', import.meta.url), 'utf8');
    assert.match(catalog, /presentation: m\.capabilities\?\.presentation \|\| \{\}/);
    assert.match(state, /const fixedDurationLabel = model\?\.presentation\?\.fixedDurationLabel;/);
    assert.match(chips, /model\?\.kind === 'video' && !fixedDurationLabel && /);
    assert.match(more, /\{fixedDurationLabel\}/);
});

// 0723 retires the 47-credit fal duplicate of Nano Banana Pro Edit. The 12-credit row
// must still power the tools, including on public pages, where ids arrive supplier-neutral (`-a2`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { guidedTools, toolGroups, GUIDED_TOOLS } from '../app/veyrnox/_lib/tools.js';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';

const survivor = (id) => ({ id, name: 'Nano Banana Pro Edit', title: 'Nano Banana Pro Edit', credits: 12, gated: false, kind: 'image', capabilities: { media: { image: { required: true } }, inputs: {} } });

for (const id of ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit-a2']) {
    test(`guided and grouped tools work with only the 12-credit row (${id})`, () => {
        const guided = guidedTools([survivor(id)]).filter((tool) => tool.modelId);
        assert.equal(guided.length, GUIDED_TOOLS.length);
        assert.ok(guided.every((tool) => tool.credits === 12 && tool.modelId === id));
        const edit = toolGroups([survivor(id)]).find((group) => group.key === 'edit');
        assert.equal(edit?.tools.length, 1);
    });
}

test('the bundled offline price list no longer sells the retired 47-credit edit', () => {
    assert.ok(!MODELS.some((model) => model.id === 'nano-banana-pro-edit' && !model.staged));
});

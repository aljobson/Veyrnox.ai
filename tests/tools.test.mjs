import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_CREATE_EXCLUDED_IDS, DIRECT_TOOLS, GUIDED_TOOLS, TOOL_DIRECTORY_EXCLUDED_IDS, TOOL_TASKS, guidedToolById, guidedTools, isTool, toolNeeds, toolGroups } from '../app/veyrnox/_lib/tools.js';
import ENGLISH from '../lib/i18n/messages/en.mjs';

const m = (id, media) => ({ id, capabilities: { media } });
const MODELS = [
    m('seedream-4', {}),
    m('topaz-upscale', { image: { required: true } }),
    m('kling-avatar-v2', { image: { required: true }, audio: { required: true } }),
    m('kling-3.0-i2v', { image: { required: true }, endImage: { required: false } }),
    m('brand-new-tool', { video: { required: true } }),
    m('optional-only', { image: { required: false } }),
];

test('a tool is a model that cannot run without an upload', () => {
    assert.deepEqual(MODELS.filter(isTool).map((x) => x.id), ['topaz-upscale', 'kling-avatar-v2', 'kling-3.0-i2v', 'brand-new-tool']);
    assert.equal(isTool({}), false);
});

test('needs lists only the required uploads, in words', () => {
    assert.equal(toolNeeds(MODELS[2]), 'an image and audio');
    assert.equal(toolNeeds(MODELS[3]), 'an image');
});

test('tools group by task, empty tasks are dropped, and an unlisted tool is never hidden', () => {
    const groups = toolGroups(MODELS);
    assert.deepEqual(groups.map((g) => [g.key, g.tools.map((t) => t.id).join(',')]), [
        ['upscale', 'topaz-upscale'], ['other', 'brand-new-tool'],
    ]);
    assert.deepEqual(toolGroups([]), []);
});

test('Make Video and Audio Performance models never fall through into More tools', () => {
    assert.deepEqual(TOOL_DIRECTORY_EXCLUDED_IDS, [
        'kling-3.0-i2v', 'kling-3.0-standard-i2v', 'kling-3.0-i2v-kie', 'kling-avatar-v2', 'latentsync',
    ]);
    assert.deepEqual(toolGroups(MODELS).flatMap((group) => group.tools).map((tool) => tool.id), ['topaz-upscale', 'brand-new-tool']);
    assert.equal(DEFAULT_CREATE_EXCLUDED_IDS.has('kling-3.0-i2v'), false, 'photo-to-video remains in Make Video');
    assert.equal(DEFAULT_CREATE_EXCLUDED_IDS.has('kling-avatar-v2'), true);
    assert.equal(DEFAULT_CREATE_EXCLUDED_IDS.has('latentsync'), true);
});

test('no model id is listed under two tasks', () => {
    const ids = TOOL_TASKS.flatMap((t) => t.ids);
    assert.equal(new Set(ids).size, ids.length);
});

test('guided tools expose live edit routes plus direct Veyrnox workflows', () => {
    const models = [
        { id: 'nano-banana-pro-edit', credits: 7, gated: false },
        { id: 'nano-banana-pro-edit-grsai', credits: 2, gated: true },
    ];
    const guided = guidedTools(models);
    assert.equal(guided.length, GUIDED_TOOLS.length + DIRECT_TOOLS.length);
    assert.ok(guided.slice(0, GUIDED_TOOLS.length).every((tool) => tool.modelId === 'nano-banana-pro-edit' && tool.credits === 7));
    assert.match(guided[0].href, /\/app\/create\?model=nano-banana-pro-edit&tool=professional-headshot/);
    assert.equal(guidedToolById('image-colorizer')?.modelIds.includes('nano-banana-pro-edit'), true);
    assert.equal(guidedToolById('missing'), null);
    assert.deepEqual(guidedTools([]), DIRECT_TOOLS);
    assert.deepEqual(DIRECT_TOOLS.map((tool) => tool.href), ['/app/oddlings', '/app/features/product-video-generator', '/app/editor']);
});

test('guided edit prompts are bounded and restore through Create arrival', () => {
    const arrival = readFileSync(new URL('../app/veyrnox/app/create/useCreateArrival.js', import.meta.url), 'utf8');
    assert.match(arrival, /guidedToolById\(params\.get\('tool'\)\)/);
    assert.match(arrival, /guidedTool\.modelIds\.includes\(wanted\)/);
    assert.match(arrival, /translation\.current\(guidedTool\.promptKey\)/);
    for (const tool of GUIDED_TOOLS) {
        const prompt = ENGLISH[tool.promptKey];
        assert.ok(prompt.length > 80 && prompt.length < 700, tool.id);
        assert.ok(tool.modelIds.length > 0, tool.id);
    }
});

test('/tools is routed, in the sitemap and survives a catalog outage', () => {
    const config = readFileSync(new URL('../next.config.mjs', import.meta.url), 'utf8');
    assert.match(config, /source: '\/tools', destination: '\/veyrnox\/tools'/);
    assert.match(readFileSync(new URL('../app/sitemap.js', import.meta.url), 'utf8'), /page\('\/tools'/);
    const page = readFileSync(new URL('../app/veyrnox/tools/page.js', import.meta.url), 'utf8');
    assert.match(page, /catch \(err\)/);
    // The sentence lives in the English catalog (ADR-0107).
    assert.match(page, /tools\.empty/);
    assert.match(readFileSync(new URL('../lib/i18n/messages/en.mjs', import.meta.url), 'utf8'), /The tool list is unavailable right now/);
});

test('/tools has a visible route loading state while its catalog is fetched', () => {
    const loading = readFileSync(new URL('../app/veyrnox/tools/loading.js', import.meta.url), 'utf8');
    assert.match(loading, /aria-busy="true"/);
    assert.match(loading, /t\('chrome.toolsLoading'\)/);
    assert.match(loading, /t\('chrome.toolsPrices'\)/);
    const en = readFileSync(new URL('../lib/i18n/messages/en.mjs', import.meta.url), 'utf8');
    assert.match(en, /Loading tools/);
    assert.match(en, /Getting current models and credit prices/);
});

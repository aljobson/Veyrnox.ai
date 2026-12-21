// UAT 2026-12-21 C-3 (0724): the supplier retired Veo 3.1 and Veo 3.1 Fast, so both are off sale. Neither is offered
// (catalog, Create, /models, music video, owner proof) or accepted (refused before any debit). Veo 3.1 Lite is unchanged.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(
    `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-role', PUBLIC_HOST: 'https://veyrnox.test' });

const { MODELS } = await import('../app/veyrnox/_lib/tokens.js');
const { fallbackModels, shelfModels } = await import('../app/veyrnox/_lib/modelList.js');
const { featuredModels } = await import('../app/veyrnox/_lib/modelSummaries.js');
const { MUSIC_VIDEO_MODELS, MUSIC_VIDEO_MODEL } = await import('../app/veyrnox/_lib/music/video/model.mjs');
const { retiredModel } = await import('../lib/retiredModels.js');
const { OWNER_PROOF_OFFERS } = await import('../lib/ownerProof.js');
const { POST } = await import('../app/api/v1/generations/route.js');

const GONE = ['veo-3.1-kie', 'veo-3.1-fast-kie'];
const GONE_PUBLIC = ['veo-3.1-a1', 'veo-3.1-fast-a1'];
const LITE = 'veo-3.1-lite-kie';
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; });

test('0724 switches off exactly Veo 3.1 and Veo 3.1 Fast, and only while Lite stays on sale', () => {
    const sql = readFileSync(new URL('../packages/db/schema/supabase/0724_retire_veo_31_and_fast.sql', import.meta.url), 'utf8')
        .replace(/--.*$/gm, '');
    const updates = [...sql.matchAll(/UPDATE\s+public\.model_catalog\b([\s\S]*?);/gi)].map((m) => m[1]);
    assert.equal(updates.length, 1);
    assert.match(updates[0], /SET\s+active\s*=\s*FALSE/i);
    assert.match(updates[0], /WHERE\s+id\s+IN\s*\('veo-3\.1-kie',\s*'veo-3\.1-fast-kie'\)/i);
    assert.doesNotMatch(sql, /veo-3\.1-lite-kie'\s+AND\s+active\s*=\s*false|credits_5s\s*=|provider_endpoint\s*=|model_routes/i,
        'no price, route or supplier change, and Lite is never switched off');
    assert.match(sql, /id = 'veo-3\.1-lite-kie' AND active\)[\s\S]*RAISE EXCEPTION 'Veo 3\.1 Lite is not on sale; nothing retired'/);
    assert.match(sql, /IF affected <> 2 THEN/);
});

test('neither model is offered on the bundled price list, the shelf, featured models, music video or owner proof; Lite is', () => {
    for (const id of GONE) {
        assert.equal(MODELS.find((m) => m.id === id)?.staged, true, id);
        assert.ok(retiredModel(id), `${id} keeps its name for old creations`);
        assert.ok(!OWNER_PROOF_OFFERS.includes(id), id);
        assert.ok(!MUSIC_VIDEO_MODELS.some((m) => m.id === id), id);
    }
    const fallback = fallbackModels().map((m) => m.id);
    for (const id of GONE_PUBLIC) assert.ok(!fallback.includes(id), id);
    assert.ok(fallback.includes('veo-3.1-lite-a1'));
    const featured = featuredModels().map((m) => m.id);
    for (const id of GONE) assert.ok(!featured.includes(id), id);

    const lite = MODELS.find((m) => m.id === LITE);
    assert.equal(lite.staged, undefined);
    assert.equal(lite.credits, 23);
    assert.equal(retiredModel(LITE), null);
    assert.ok(OWNER_PROOF_OFFERS.includes(LITE));
    assert.equal(MUSIC_VIDEO_MODEL.id, LITE);

    // The live catalog lists active rows only (lib/publicCatalog.js); an inactive row never reaches the shelf.
    const shelf = shelfModels([{ id: 'veo-3.1-lite-a1', name: 'Veo 3.1 Lite', capabilities: { inputs: { prompt: {} }, media: {} } }]);
    assert.deepEqual(shelf.map((m) => m.id), ['veo-3.1-lite-a1']);
});

async function submit(modelId, active) {
    const calls = [];
    globalThis.fetch = async (url) => {
        const u = new URL(url);
        const name = u.hostname === 'db.test' ? u.pathname.split('/').pop() : 'provider-submit';
        calls.push(name);
        if (name === 'check_generation_rate_limit') return Response.json({ ok: true });
        if (name === 'model_catalog') return Response.json([{
            id: modelId, provider: 'crun', active, credits_5s: 45, modality: 'text-to-video', gated_flag: false,
            provider_endpoint: `crun:google/veo3-1-${modelId.includes('lite') ? 'lite-' : modelId.includes('fast') ? 'fast-' : ''}t2v`,
        }]);
        return Response.json({ ok: false, code: 'TEST_STOP' }, { status: 500 });
    };
    const response = await POST(new Request('https://veyrnox.test/api/v1/generations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': 'test-auth' },
        body: JSON.stringify({ model_id: modelId, idempotency_key: 'veo-off-sale-0001', inputs: { prompt: 'A harbour at dawn' } }),
    }));
    return { status: response.status, body: await response.json().catch(() => null), calls };
}

test('a submit for either model is refused with model_not_found before any debit', async () => {
    // The owner-proof route (Veo with a photo) is covered in tests/crunVeoI2v.test.mjs: it is refused there too.
    for (const id of [...GONE, ...GONE_PUBLIC]) {
        const result = await submit(id, false);
        assert.equal(result.status, 404, id);
        assert.deepEqual(result.body, { error: 'model_not_found' });
        assert.deepEqual(result.calls, ['check_generation_rate_limit', 'model_catalog'], `${id}: nothing after the catalog check`);
    }
});

test('Veo 3.1 Lite is still accepted: its active row passes the catalog check', async () => {
    const result = await submit(LITE, true);
    assert.notDeepEqual(result.body, { error: 'model_not_found' });
    assert.notEqual(result.status, 404);
    assert.deepEqual(result.calls.slice(0, 2), ['check_generation_rate_limit', 'model_catalog']);
    // With no supplier configured in this test, Lite stops at the gateway step, after the catalog check.
    assert.deepEqual([result.status, result.body], [503, { error: 'gateway_not_configured' }]);
});

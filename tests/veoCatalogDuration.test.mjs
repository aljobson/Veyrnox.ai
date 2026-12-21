import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogOutput, pricedDuration, EIGHT_SECOND_VEO } from '../lib/veoLiteDuration.js';
import { toPublicModels } from '../lib/publicCatalog.js';
import { withPublicModelIds, publicModelId } from '../lib/publicModelIds.js';
import { PROMPT_ROUTES } from '../lib/promptRouteLimits.js';
import { buildRequest as buildCrun, parseEndpoint as parseCrun } from '../packages/adapters/crun.js';
import { buildRequest as buildKie, parseEndpoint as parseKie } from '../packages/adapters/kie.js';
import { MODELS as TOKEN_MODELS, clipCredits } from '../app/veyrnox/_lib/tokens.js';

const VEO = [
    ['veo-3.1-lite-kie', 23],
    ['veo-3.1-fast-kie', 45],
    ['veo-3.1-kie', 338],
];

// What one route really sends to its supplier for a default text-to-video request.
function suppliedSeconds(endpoint) {
    const inputs = { prompt: 'A red lighthouse at dusk', aspect_ratio: '16:9', duration_seconds: 5 };
    if (endpoint.startsWith('crun:')) {
        const built = buildCrun(parseCrun(endpoint), inputs);
        assert.equal(built.ok, true, `${endpoint} ${built.error}`);
        return built.body.input.duration;
    }
    const built = buildKie(parseKie(endpoint), inputs);
    assert.equal(built.ok, true, `${endpoint} ${built.error}`);
    return Number(built.body.duration ?? built.body.input?.duration);
}

test('C-3: every Veo model lists the length its routes really make, at an unchanged price', () => {
    assert.deepEqual(Object.values(EIGHT_SECOND_VEO).sort(), VEO.map(([id]) => id).sort());
    for (const [id, credits] of VEO) {
        const routes = PROMPT_ROUTES[id];
        assert.ok(routes?.length, id);
        const lengths = new Set(routes.map(suppliedSeconds));
        assert.deepEqual([...lengths], [8], `${id} routes send one fixed length`);
        for (const endpoint of routes) {
            const [model] = withPublicModelIds(toPublicModels([{ id, modality: 'text-to-video', name: id, provider: endpoint.split(':')[0] === 'veo' ? 'kie' : 'crun', provider_endpoint: endpoint, credits_5s: credits }])).map(catalogOutput);
            assert.equal(model.id, publicModelId(id));
            assert.deepEqual(model.durations, [8], `${model.id} via ${endpoint}`);
            assert.deepEqual(model.capabilities.lengths, [8], `${model.id} via ${endpoint}`);
            assert.equal(model.capabilities.presentation.fixedDurationLabel, '8s');
            // The page sends 8; the gateway prices it as the one 5 s unit the row is costed at.
            assert.equal(pricedDuration(id, 8), 5);
            assert.equal(clipCredits(credits, pricedDuration(id, 8)), credits, `${id} stays ${credits} credits`);
        }
        const token = TOKEN_MODELS.find((m) => m.id === id);
        assert.equal(token?.presentation?.fixedDurationLabel, '8s', id);
    }
    assert.equal(pricedDuration('kling-2.6-pro-kie', 8), 8, 'other models keep their seconds');
    assert.equal(pricedDuration('veo-3.1-kie', 5), 5, 'the legacy 5 s unit still passes');
});

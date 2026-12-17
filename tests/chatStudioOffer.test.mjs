// Chat's offer of a Studio card without a chosen skill (ADR-0073 amendment 1): which models may be named, and what is said.
import test from 'node:test';
import assert from 'node:assert/strict';
import { offerableModels, readEarlierMedia, readStudioOffer, studioOfferFor, OFFER_DEADLINE_MS } from '../lib/chatStudioOffer.js';
import { STUDIO_OFFER_SHORT, estimateTokens, studioOfferInstruction } from '../lib/chat.js';
import { parseStudioDrafts } from '../app/veyrnox/_lib/studioSkills.js';
import { toPublicModels } from '../lib/publicCatalog.js';

const route = (over = {}) => ({ supplier: 'fal', endpoint: 'fal-ai/nano-banana', state: 'active', parity_record: 'ok', provenance: 'official', priority: 1, breaker_opened_at: null, ...over });
const row = (over = {}) => {
    const r = { active: true, id: 'nano-banana', name: 'Nano Banana', modality: 'text-to-image', credits_5s: 10, gated_flag: false, provider: 'fal', provider_endpoint: 'fal-ai/nano-banana', updated_at: null, ...over };
    return { ...r, routes: over.routes ?? [route({ supplier: r.provider, endpoint: r.provider_endpoint })] };
};
const SPEECH = row({ id: 'inworld-tts', name: 'Inworld', modality: 'text-to-speech', credits_5s: 6, provider_endpoint: 'fal-ai/inworld-tts' });
const open = { falOpen: true, supplier: () => ({ key: () => 'k', check: () => ({ ok: true }) }) };
const ids = (rows, over = {}) => offerableModels(rows, { ...open, ...over }).map((m) => `${m.id}|${m.kind}`);

test('the cheapest open model of each kind, and speech is really speech', () => {
    assert.deepEqual(ids([row({ id: 'dearer-image', credits_5s: 30 }), row(), SPEECH]), ['nano-banana|image', 'inworld-tts|speech']);
    assert.deepEqual(ids([row({ modality: 'text-to-audio' })]), [], 'a sound effect is not speech');
});

test('a paused, gated or closed model is never offered', () => {
    for (const [why, bad] of Object.entries({
        inactive: { active: false }, 'missing active': { active: undefined }, gated: { gated_flag: true }, 'no capability record': { provider_endpoint: 'fal-ai/not-a-model' },
        'no price': { credits_5s: 0 }, 'no routes': { routes: [] },
        'route paused': { routes: [route({ state: 'paused' })] }, 'route not proven': { routes: [route({ parity_record: null })] },
        'route unverified': { routes: [route({ provenance: 'unverified' })] }, 'breaker open': { routes: [route({ breaker_opened_at: '2026-01-01T00:00:00Z' })] },
        'breaker unknown': { routes: [route({ breaker_opened_at: undefined })] }, 'another supplier only': { routes: [route({ supplier: 'kie' })] },
    })) assert.deepEqual(ids([row(bad)]), [], why);
    assert.deepEqual(ids([row()], { falOpen: false }), [], 'fal paused');
    assert.deepEqual(ids([row()], { supplier: () => ({ key: () => null, check: () => ({ ok: true }) }) }), [], 'supplier not set up');
    assert.deepEqual(ids([row()], { supplier: () => null }), [], 'unknown supplier');
    assert.deepEqual(ids([row()], { supplier: () => ({ key: () => 'k', check: () => ({ ok: false }) }) }), [], 'the supplier would refuse a prompt alone');
});

test('a model that needs more than a prompt, or whose id names a supplier, is never offered', () => {
    assert.deepEqual(ids([row({ id: 'kling-3.0-i2v', modality: 'text-to-video', provider_endpoint: 'fal-ai/kling-video/v3/standard/image-to-video' })]), []);
    assert.deepEqual(ids([row({ id: 'nano-banana-fal' })]), []);
});

const db = (over = {}) => async (table) => ({ model_catalog: [row(), SPEECH], fal_capacity_policy: [{ enabled: false }], fal_admission_control: [{ paused: false }], ...over })[table];
const read = (select, over = {}) => readStudioOffer({ cfg: {}, select, supplier: open.supplier, generationOff: () => false, ...over });

test('each read is fresh, filtered and bounded', async () => {
    const seen = [];
    const models = await read(async (table, q, cfg) => { seen.push([table, q, cfg]); return db()(table); });
    assert.deepEqual(models, [{ id: 'nano-banana', kind: 'image' }, { id: 'inworld-tts', kind: 'speech' }]);
    const [, query, cfg] = seen.find(([t]) => t === 'model_catalog');
    assert.match(query.filter, /active=eq\.true/); assert.match(query.filter, /gated_flag=eq\.false/);
    assert.equal(cfg.timeoutMs, OFFER_DEADLINE_MS);
    assert.ok(OFFER_DEADLINE_MS <= 500);
});

test('a fal switch that is on, missing or unreadable closes fal models', async () => {
    for (const over of [{ fal_capacity_policy: [{ enabled: true }] }, { fal_admission_control: [{ paused: true }] }, { fal_capacity_policy: [] }, { fal_admission_control: [{}] }]) {
        assert.deepEqual(await read(db(over)), [], JSON.stringify(over));
    }
});

test('an error, a broken answer, a hung read or generation switched off gives no models and never throws', async () => {
    assert.deepEqual(await read(async () => { throw new Error('down'); }), []);
    assert.deepEqual(await read(() => { throw new Error('down now'); }), []);
    assert.deepEqual(await read(async () => null), []);
    assert.deepEqual(await read(db({ model_catalog: [null, {}] })), []);
    const started = Date.now();
    assert.deepEqual(await read(() => new Promise(() => {}), { deadlineMs: 20 }), []);
    assert.ok(Date.now() - started < 400);
    let reads = 0;
    assert.deepEqual(await read(async () => { reads += 1; return []; }, { generationOff: () => true }), []);
    assert.equal(reads, 0);
});

test('the text: short enough for its place, no price, songs go to Music Studio, nothing is claimed as made', () => {
    const three = [{ id: 'a-long-model-name-4.5-fast', kind: 'image' }, { id: 'a-long-model-name-4.5-video', kind: 'video' }, { id: 'a-long-model-name-4.5-speech', kind: 'speech' }];
    const full = studioOfferInstruction(three);
    assert.ok(estimateTokens(full) <= 250, `${estimateTokens(full)} tokens`);
    for (const m of three) assert.ok(full.includes(`${m.id}|${m.kind}`));
    assert.match(full, /```studio\n\{"model":"<id>","prompt":"<prompt>"\}\n```/);
    for (const text of [full, studioOfferInstruction([])]) {
        assert.match(text, /Music Studio/); assert.match(text, /Create/); assert.doesNotMatch(text, /\d+ credits/i);
        assert.match(text, /never say/i);
    }
    for (const text of [full, studioOfferInstruction(three, { confirm: true })]) {
        assert.ok(estimateTokens(text) <= 250, `${estimateTokens(text)} tokens`);
        assert.match(text, /work from words only/, 'a photo the person wants changed must not get a card that ignores it');
        assert.match(text, /own photo, video or sound[^.]*give no block/);
    }
    assert.ok(!studioOfferInstruction([]).includes('```'), 'with no open model there is no block to write');
    // The short form is on top of the priced input, so it stays small. It speaks to the person in whole sentences, as the full form does.
    assert.ok(estimateTokens(STUDIO_OFFER_SHORT) <= 70, `${estimateTokens(STUDIO_OFFER_SHORT)} tokens`);
    assert.doesNotMatch(STUDIO_OFFER_SHORT, /point to Create|```/i);
    assert.match(STUDIO_OFFER_SHORT, /they can create it in Create, or a song in Music Studio\./);
    assert.match(STUDIO_OFFER_SHORT, /"Open Create and add your photo there\." in their language/);
});

test('the text names only listed ids, each kind that has no open model, the square shape, and a whole sentence for the person', () => {
    const all = [{ id: 'a-long-model-name-4.5-fast', kind: 'image' }, { id: 'a-long-model-name-4.5-video', kind: 'video' }, { id: 'a-long-model-name-4.5-speech', kind: 'speech' }];
    for (const confirm of [false, true]) for (let pick = 1; pick < 8; pick += 1) {
        const models = all.filter((_, i) => pick & (1 << i));
        const closed = all.filter((m) => !models.includes(m)).map((m) => m.kind);
        const text = studioOfferInstruction(models, { confirm });
        assert.ok(estimateTokens(text) <= 250, `${models.length} models, confirm ${confirm}: ${estimateTokens(text)} tokens`);
        assert.match(text, /only the ids below/i);
        assert.match(text, /"1:1" for square \(carré\)/);
        assert.match(text, /"Open Create and add your photo there\." in their language/);
        assert.doesNotMatch(text, /point to Create/i, 'the person could be shown these words as they are');
        const said = /No model is open for ([a-z, ]+)\./.exec(text)?.[1].split(', ') ?? [];
        assert.deepEqual(said, closed);
        if (closed.length) assert.match(text, /No model is open for [^.]+\. If asked, give no block; say only "Open Create to start it\." in their language\./);
        for (const m of models) assert.ok(text.includes(`\n${m.id}|${m.kind}`));
    }
});

test('no reply the chat is told to give says "make": the website says Create', () => {
    const models = [{ id: 'a', kind: 'image' }, { id: 'b', kind: 'video' }, { id: 'c', kind: 'speech' }];
    const texts = [STUDIO_OFFER_SHORT, ...[false, true].flatMap((confirm) => [0, 1, 2, 3].map((n) => studioOfferInstruction(models.slice(0, n), { confirm })))];
    for (const text of texts) {
        // What the person reads: a quoted sentence (it starts with a capital letter), or what follows "say (in one short line) that they can".
        const replies = [...text.matchAll(/"([A-Z][^"]*)"/g), ...text.matchAll(/\bsay (?:in one short line )?(?:that )?(they can [^.]*)\./g)].map((m) => m[1]);
        assert.ok(replies.length, 'the text gives the chat something to say');
        for (const reply of replies) assert.doesNotMatch(reply, /\bmak(?:e|es|ing)\b/i);
    }
    assert.match(STUDIO_OFFER_SHORT, /say they can create it in Create/);
    assert.match(studioOfferInstruction([]), /say in one short line that they can create it in Create\./);
});

const turn = (over = {}) => ({ text: 'make a picture of a fox', options: {}, studioCards: true, ...over });
const reading = (models = [{ id: 'nano-banana', kind: 'image' }]) => { const f = async () => { f.n += 1; return models; }; f.n = 0; return f; };

test('turns that already have their own format get no offer and cost no read', async () => {
    for (const [why, args] of Object.entries({
        skill: { systemPrompt: 'x ```studio y' }, research: { turn: turn({ options: { research: true } }) },
        'lyrics in the message': { turn: turn({ text: 'BEGIN REVISED LYRICS' }) },
        'lyrics in the history': { history: [{ role: 'user', content: 'BEGIN REPLACEMENT LINES' }] },
        'lyrics in the instructions': { systemPrompt: 'BEGIN REVISED LYRICS' },
    })) {
        const r = reading();
        assert.equal(await studioOfferFor({ turn: turn(), systemPrompt: '', history: [], read: r, ...args }), '', why);
        assert.equal(r.n, 0, why);
    }
});

test('the full text shares the 1,000 tokens of the instructions; long instructions get the one short line', async () => {
    const small = await studioOfferFor({ turn: turn(), systemPrompt: 'Be brief.', history: null, read: reading() });
    assert.match(small, /nano-banana\|image/);
    const r = reading();
    assert.equal(await studioOfferFor({ turn: turn(), systemPrompt: 'x'.repeat(3900), history: [], read: r }), STUDIO_OFFER_SHORT);
    const kanji = '漢'.repeat(850);
    assert.equal(await studioOfferFor({ turn: turn(), systemPrompt: kanji, history: [], read: reading() }), STUDIO_OFFER_SHORT);
    for (let n = 0; n <= 4000; n += 50) {
        const own = 'x'.repeat(n);
        const text = await studioOfferFor({ turn: turn(), systemPrompt: own, history: [], read: reading() });
        assert.ok(text === STUDIO_OFFER_SHORT || estimateTokens(own) + estimateTokens(text) <= 1000, `${n}`);
    }
});

test('with a file of the person\'s own, now or earlier, no model is named and no block is asked for', async () => {
    const offer = (over) => studioOfferFor({ turn: turn(), systemPrompt: 'Be brief.', history: [], read: reading(), ...over });
    const models = reading(); const earlier = reading(true);
    const cases = {
        'in this message': await offer({ attached: true, read: models, earlierMedia: earlier }), 'in an earlier message': await offer({ earlierMedia: async () => true }),
        'and Confirm mode': await offer({ attached: true, turn: turn({ options: { agent_mode: 'confirm' } }) }),
    };
    assert.deepEqual([models.n, earlier.n], [0, 0], 'a file in this message needs no read');
    for (const [why, text] of Object.entries(cases)) {
        assert.equal(text, studioOfferInstruction([], { ownMedia: true }), why);
        assert.doesNotMatch(text, /```|nano-banana|\|image|block/, why);
        assert.match(text, /they can create it in Create\./); assert.match(text, /"Open Create and add your photo there\." in their language/);
        assert.ok(estimateTokens(text) <= 250, why);
    }
    assert.match(await offer({ earlierMedia: async () => false }), /nano-banana\|image/);
    assert.equal(await offer({ earlierMedia: async () => null }), studioOfferInstruction([]), 'not known: no model is offered');
    assert.equal(await offer({ systemPrompt: 'x ```studio y', attached: true }), '', 'a chosen skill keeps its own text');
});

test('a client that does not say it can show the cards gets no model and no block, and costs no read', async () => {
    for (const studioCards of [undefined, false, 'true', 1]) {
        for (const options of [{}, { agent_mode: 'confirm' }]) {
            const models = reading(); const earlier = reading(false);
            const text = await studioOfferFor({ turn: turn({ studioCards, options }), systemPrompt: 'Be brief.', history: [], read: models, earlierMedia: earlier });
            assert.equal(text, studioOfferInstruction([], { ownMedia: true }), String(studioCards));
            assert.doesNotMatch(text, /```|nano-banana|\|image|block/);
            assert.match(text, /they can create it in Create\./); assert.match(text, /"Open Create and add your photo there\."/);
            assert.ok(estimateTokens(text) <= 250);
            assert.deepEqual([models.n, earlier.n], [0, 0], 'nothing is read');
        }
        assert.equal(await studioOfferFor({ turn: turn({ studioCards }), systemPrompt: 'x ```studio y', history: [], read: reading() }), '', 'a chosen skill keeps its own text');
        assert.equal(await studioOfferFor({ turn: turn({ studioCards }), systemPrompt: 'x'.repeat(3900), history: [], read: reading() }), STUDIO_OFFER_SHORT);
    }
});

test('an earlier file is found with one small read of this chat only, and a read that fails is "not known"', async () => {
    const seen = [];
    const ask = (select, over = {}) => readEarlierMedia({ cfg: {}, userId: 'u1', threadId: 't1', select, ...over });
    assert.equal(await ask(async (...args) => { seen.push(args); return [{ id: 'j1' }]; }), true);
    const [[table, query, cfg]] = seen;
    assert.deepEqual([seen.length, table, query.columns, cfg.timeoutMs], [1, 'jobs', 'id', OFFER_DEADLINE_MS]);
    assert.deepEqual(query.filter.split('&'), ['user_id=eq.u1', 'inputs->>thread_id=eq.t1', 'inputs->>attachments=not.is.null', 'limit=1']);
    assert.equal(await ask(async () => []), false);
    for (const bad of [async () => { throw new Error('down'); }, async () => null]) assert.equal(await ask(bad), null);
    const started = Date.now();
    assert.equal(await ask(() => new Promise(() => {}), { deadlineMs: 20 }), null);
    assert.ok(Date.now() - started < 400);
});

test('Confirm mode waits for the approval before it gives the block', async () => {
    const text = await studioOfferFor({ turn: turn({ options: { agent_mode: 'confirm' } }), systemPrompt: '', history: [], read: reading() });
    assert.match(text, /only after .*approv/i);
    assert.doesNotMatch(await studioOfferFor({ turn: turn(), systemPrompt: '', history: [], read: reading() }), /approv/i);
});

test('a reply that follows the text becomes one priced card for an offered model', () => {
    const [offered] = offerableModels([row()], open);
    const models = toPublicModels([row()]).map((m) => ({ ...m, kind: 'image', media: {} }));
    const drafts = parseStudioDrafts(`Here is your fox.\n\n\`\`\`studio\n{"model":"${offered.id}","prompt":"a red fox"}\n\`\`\``, models);
    assert.deepEqual(drafts.map((d) => [d.model, d.credits, d.needs]), [['nano-banana', 10, []]]);
});

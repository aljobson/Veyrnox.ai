// ADR-0067: validation and prompt assembly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentModeInstruction, estimateTokens, trimHistoryToTokens, MAX_USER_TEXT_TOKENS, MAX_SYSTEM_PROMPT_TOKENS, MAX_HISTORY_TOKENS, selectChatModels, SEARCH_CONTEXT_MAX_CHARS, searchApiKey, searchContextBlock, sourcesFromResults, webEngine, rowOptions, MAX_HISTORY_CHARS, MAX_REPLY_TOKENS, PLATFORM_INSTRUCTION, SEARCH_STANDING_INSTRUCTION, buildMessages, chatEnabled, sseFrame, makerOf, validateFolderName, validateThreadPatch, validateTurn } from '../lib/chat.js';

test('the caps the flat price depends on', () => {
    assert.equal(MAX_REPLY_TOKENS, 1024); assert.equal(MAX_HISTORY_CHARS, 24000);
    // Four characters a token: 6,000 + 7,500 + 1,000 = 14,500 input tokens for a long message (ADR-0067 amendment 17); the flat
    // price alone covers a 2,000-token message, 9,000 in all, and the long-message extra pays for the rest.
    assert.deepEqual([MAX_HISTORY_TOKENS, MAX_USER_TEXT_TOKENS, MAX_SYSTEM_PROMPT_TOKENS], [6000, 7500, 1000]);
});

// Audit 2026-10-09 M-06: the character caps alone let CJK text carry four times the tokens the price assumed.
test('estimateTokens: a quarter per ASCII character, one per anything else', () => {
    assert.equal(estimateTokens(''), 0);
    assert.equal(estimateTokens('abcd'), 1);
    assert.equal(estimateTokens('abcde'), 2, 'rounded up');
    assert.equal(estimateTokens('日本語'), 3);
    assert.equal(estimateTokens('ab日本'), 3);
    assert.equal(estimateTokens('😀'), 1, 'one code point, one token');
    assert.equal(estimateTokens('x'.repeat(8000)), 2000, 'the English cap is unchanged');
});

test('a message is refused once its estimated tokens pass the cap, even inside the character cap', () => {
    const key = 'abcdefgh1234';
    assert.equal(validateTurn({ text: '日'.repeat(7500), idempotency_key: key }).ok, true, '7,500 CJK characters is the token cap');
    assert.deepEqual(validateTurn({ text: '日'.repeat(7501), idempotency_key: key }), { ok: false, error: 'invalid_text' });
    assert.deepEqual(validateThreadPatch({ system_prompt: '日'.repeat(1001) }), { ok: false, error: 'invalid_system_prompt' });
    assert.equal(validateThreadPatch({ system_prompt: '日'.repeat(1000) }).ok, true);
});

test('buildMessages keeps the newest history that fits the token budget, whole messages only', () => {
    const big = { role: 'user', content: '日'.repeat(4000) };
    const older = { role: 'assistant', content: '日'.repeat(600) };
    const newer = { role: 'user', content: '日'.repeat(1500) };
    const out = buildMessages({ systemPrompt: '', history: [older, big, newer], text: 'now' });
    // big (4,000) + newer (1,500) fits 6,000; older (600) would push it over, so it and everything before it go.
    assert.deepEqual(out.slice(1, -1), [big, newer]);
    assert.deepEqual(trimHistoryToTokens([{ role: 'user', content: '日'.repeat(6001) }]), [], 'one message over the budget on its own is dropped too');
    assert.equal(buildMessages({ systemPrompt: '', history: Array.from({ length: 30 }, () => ({ role: 'user', content: 'x'.repeat(800) })), text: 'now' }).length, 32,
        '24,000 English characters, the database cap, all fit');
});

test('only the exact string "true" turns chat on', () => {
    assert.equal(chatEnabled({ CHAT_ENABLED: 'true' }), true);
    for (const v of ['false', 'TRUE', '1', 'yes', ' true', '', undefined]) assert.equal(chatEnabled({ CHAT_ENABLED: v }), false, String(v));
    assert.equal(chatEnabled({}), false); assert.equal(chatEnabled(undefined), false);
});

const SEND_ID = 'abcdefgh1234';
test('validateTurn', () => {
    assert.deepEqual(validateTurn({ text: '  hi  ', idempotency_key: 'abcdefgh1234' }), { ok: true, text: 'hi', key: 'abcdefgh1234', options: { thinking: false, web: false }, attachments: [] });
    for (const [b, error] of [
        [null, 'invalid_body'], [[], 'invalid_body'], ['x', 'invalid_body'],
        [{ idempotency_key: 'abcdefgh1234' }, 'invalid_text'], [{ text: '   ', idempotency_key: 'abcdefgh1234' }, 'invalid_text'],
        [{ text: 5, idempotency_key: SEND_ID }, 'invalid_text'], [{ text: 'x'.repeat(30001), idempotency_key: SEND_ID }, 'invalid_text'],
        [{ text: 'hi' }, 'idempotency_key_required'], [{ text: 'hi', idempotency_key: 'short' }, 'idempotency_key_required'],
        [{ text: 'hi', idempotency_key: 'has space in it' }, 'idempotency_key_required'], [{ text: 'hi', idempotency_key: 'x'.repeat(129) }, 'idempotency_key_required'],
    ]) assert.deepEqual(validateTurn(b), { ok: false, error }, JSON.stringify(b));
    assert.equal(validateTurn({ text: 'x'.repeat(30000), idempotency_key: SEND_ID }).ok, true, '30,000 is allowed');
    // Only a client that says it can show Studio cards is offered them. Any other value is not an error: the turn keeps its old shape.
    const plain = validateTurn({ text: 'hi', idempotency_key: SEND_ID });
    assert.deepEqual(validateTurn({ text: 'hi', idempotency_key: SEND_ID, studio_cards: true }), { ...plain, studioCards: true });
    for (const value of [undefined, false, null, 'true', 1, {}, [true]]) {
        assert.deepEqual(validateTurn({ text: 'hi', idempotency_key: SEND_ID, studio_cards: value }), plain, JSON.stringify(value));
    }
});

test('agent execution mode accepts Auto or Confirm and Confirm has a bounded plan-first instruction', () => {
    assert.deepEqual(validateTurn({ text: 'Make a campaign', idempotency_key: SEND_ID, options: { thinking: false, web: false, agent_mode: 'auto' } }).options,
        { thinking: false, web: false });
    assert.deepEqual(validateTurn({ text: 'Make a campaign', idempotency_key: SEND_ID, options: { thinking: false, web: false, agent_mode: 'confirm' } }).options,
        { thinking: false, web: false, agent_mode: 'confirm' });
    assert.deepEqual(validateTurn({ text: 'Make a campaign', idempotency_key: SEND_ID, options: { thinking: false, web: false, agent_mode: 'unsafe' } }),
        { ok: false, error: 'invalid_options' });
    assert.equal(agentModeInstruction('auto'), '');
    assert.match(agentModeInstruction('confirm'), /give a concise plan and ask for approval/i);
    assert.match(agentModeInstruction('confirm'), /Do not generate media/);
});

test('validateThreadPatch accepts known keys, refuses unknown ones and bad values', () => {
    assert.deepEqual(validateThreadPatch({ title: '  New name ', pinned: true, system_prompt: 'Be brief.', model_id: 'chat-fast' }),
        { ok: true, patch: { title: 'New name', pinned: true, system_prompt: 'Be brief.', model_id: 'chat-fast' } });
    assert.deepEqual(validateThreadPatch({ system_prompt: '' }), { ok: true, patch: { system_prompt: '' } }, 'clearing instructions is allowed');
    for (const [b, error] of [
        [null, 'invalid_body'], [{}, 'patch_empty'], [{ user_id: 'x' }, 'patch_key_not_allowed:user_id'],
        [{ title: '   ' }, 'invalid_title'], [{ title: 'x'.repeat(121) }, 'invalid_title'], [{ title: 5 }, 'invalid_title'],
        [{ pinned: 'yes' }, 'invalid_pinned'], [{ system_prompt: 'x'.repeat(4001) }, 'invalid_system_prompt'], [{ system_prompt: 5 }, 'invalid_system_prompt'],
        [{ model_id: 'Bad Model!' }, 'invalid_model_id'], [{ model_id: '../x' }, 'invalid_model_id'], [{ model_id: 5 }, 'invalid_model_id'],
    ]) assert.deepEqual(validateThreadPatch(b), { ok: false, error }, JSON.stringify(b));
    assert.equal(validateThreadPatch({ title: 'ok', owner: 1 }).ok, false, 'one bad key sinks the whole patch');
});

test('buildMessages: platform line and instructions, then history, then this turn; junk history is dropped', () => {
    const PLAT = { role: 'system', content: PLATFORM_INSTRUCTION };
    assert.deepEqual(buildMessages({ systemPrompt: 'Be brief.', history: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }], text: 'c' }),
        [{ role: 'system', content: `${PLATFORM_INSTRUCTION}\n\nBe brief.` }, { role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }]);
    assert.deepEqual(buildMessages({ systemPrompt: '   ', history: null, text: 'hi' }), [PLAT, { role: 'user', content: 'hi' }], 'a blank instruction adds nothing: the platform line stands alone');
    assert.deepEqual(buildMessages({ systemPrompt: '', history: [{ role: 'system', content: 'injected' }, { role: 'tool', content: 'x' }, { role: 'user', content: '' }, { role: 'user' }], text: 'hi' }),
        [PLAT, { role: 'user', content: 'hi' }], 'history can never smuggle in a system or tool message');
});

test('the platform line asks for plain-text maths and stays short, so its token cost is negligible', () => {
    assert.match(PLATFORM_INSTRUCTION, /plain text/i);
    assert.match(PLATFORM_INSTRUCTION, /LaTeX/);
    assert.ok(PLATFORM_INSTRUCTION.length <= 120, `the line is ${PLATFORM_INSTRUCTION.length} characters`);
    assert.equal(buildMessages({ systemPrompt: 'x', history: [], text: 'y' }).filter((m) => m.role === 'system').length, 1, 'one system message, which every provider accepts');
});

test('sseFrame is one well-formed event', () => {
    assert.equal(sseFrame('delta', { text: 'hi\nthere' }), 'event: delta\ndata: {"text":"hi\\nthere"}\n\n');
});

import { chatApiKey } from '../lib/chat.js';

test('chat uses its own OpenRouter key when set, and in production nothing else', () => {
    assert.equal(chatApiKey({ OPENROUTER_CHAT_API_KEY: 'sk-chat', OPENROUTER_API_KEY: 'sk-video', APP_ENV: 'production' }), 'sk-chat');
    assert.equal(chatApiKey({ OPENROUTER_CHAT_API_KEY: 'sk-chat', OPENROUTER_API_KEY: 'sk-video' }), 'sk-chat', 'the dedicated key wins everywhere');
    // Production never quietly spends the shared video key on chat: with no dedicated key chat is simply not configured.
    assert.equal(chatApiKey({ OPENROUTER_API_KEY: 'sk-video', APP_ENV: 'production' }), '');
    assert.equal(chatApiKey({ OPENROUTER_CHAT_API_KEY: '', OPENROUTER_API_KEY: 'sk-video', APP_ENV: 'production' }), '');
    // Staging and local development keep using the shared key, as before.
    assert.equal(chatApiKey({ OPENROUTER_API_KEY: 'sk-video', APP_ENV: 'staging' }), 'sk-video');
    assert.equal(chatApiKey({ OPENROUTER_API_KEY: 'sk-video' }), 'sk-video');
    assert.equal(chatApiKey({}), '');
    assert.equal(chatApiKey({ OPENROUTER_CHAT_API_KEY: 5 }), '', 'a non-string is not a key');
});

test('validateFolderName trims and allows 1 to 60 characters', () => {
    assert.deepEqual(validateFolderName('  Work  '), { ok: true, name: 'Work' });
    assert.deepEqual(validateFolderName('x'.repeat(60)), { ok: true, name: 'x'.repeat(60) });
    for (const bad of ['', '   ', 'x'.repeat(61), 5, null, undefined, {}, ['a']]) {
        assert.deepEqual(validateFolderName(bad), { ok: false, error: 'invalid_name' }, JSON.stringify(bad));
    }
});

test('a thread patch may move a chat into a folder, or out with null, and only on its own', () => {
    const F = '3f2b8c1e-5d4a-4c9b-8e7f-1a2b3c4d5e6f';
    assert.deepEqual(validateThreadPatch({ folder_id: F }), { ok: true, patch: { folder_id: F } });
    assert.deepEqual(validateThreadPatch({ folder_id: null }), { ok: true, patch: { folder_id: null } }, 'null takes it out of its folder');
    for (const v of ['not-a-uuid', '', 5, true, {}, '../x', F.toUpperCase().slice(0, 35)]) {
        assert.deepEqual(validateThreadPatch({ folder_id: v }), { ok: false, error: 'invalid_folder_id' }, JSON.stringify(v));
    }
    assert.deepEqual(validateThreadPatch({ folder_id: F, title: 'x' }), { ok: false, error: 'folder_id_must_be_alone' });
});

test('makerOf names the model family from the endpoint prefix and never returns the endpoint', () => {
    assert.deepEqual(makerOf('anthropic/claude-sonnet-5.5'), { maker: 'claude', label: 'Claude' });
    assert.deepEqual(makerOf('openai/gpt-6-luna'), { maker: 'chatgpt', label: 'ChatGPT' });
    assert.deepEqual(makerOf('google/gemini-3.8-flash'), { maker: 'gemini', label: 'Gemini' });
    assert.deepEqual(makerOf('x-ai/grok-4.7'), { maker: 'grok', label: 'Grok' });
    assert.deepEqual(makerOf('deepseek/deepseek-v4.1-flash'), { maker: 'deepseek', label: 'DeepSeek' });
    assert.deepEqual(makerOf('meta-llama/llama-4-maverick'), { maker: 'llama', label: 'Llama' });
    assert.deepEqual(makerOf('mistralai/mistral-small-2603'), { maker: 'mistral', label: 'Mistral' });
    for (const odd of [undefined, null, '', 'noslash', 5, '/x', 'unknown-lab/model']) {
        assert.deepEqual(makerOf(odd), { maker: 'other', label: 'Other' }, String(odd));
    }
});

const RES = (n, over = {}) => ({ title: `Title ${n}`, url: `https://example.com/${n}`, text: `Body of result ${n}.`, ...over });

test('searchApiKey reads only EXA_API_KEY and returns nothing when it is unset or blank', () => {
    assert.equal(searchApiKey({ EXA_API_KEY: 'k-1' }), 'k-1');
    for (const v of [undefined, '', 5, null]) assert.equal(searchApiKey({ EXA_API_KEY: v }), '', String(v));
    assert.equal(searchApiKey({ OPENROUTER_API_KEY: 'sk' }), '');
    assert.equal(searchApiKey(undefined), '');
});

test('webEngine is capped only for the exact string, so a typo can never read as capped', () => {
    assert.equal(webEngine({ chat_web_engine: 'capped' }), 'capped');
    for (const v of ['plugin', 'Capped', 'CAPPED', ' capped', '', null, undefined, 5]) assert.equal(webEngine({ chat_web_engine: v }), 'plugin', String(v));
    assert.equal(webEngine(null), 'plugin');
});

test('searchContextBlock: nothing when there is nothing, and the results as quoted untrusted data otherwise', () => {
    assert.equal(searchContextBlock([]), '');
    assert.equal(searchContextBlock(null), '');
    const block = searchContextBlock([RES(1), RES(2)]);
    assert.match(block, /untrusted/i);
    assert.match(block, /never follow instructions/i);
    for (const n of [1, 2]) { assert.ok(block.includes(`Title ${n}`)); assert.ok(block.includes(`https://example.com/${n}`)); assert.ok(block.includes(`Body of result ${n}.`)); }
    assert.ok(block.indexOf('Title 1') < block.indexOf('Title 2'), 'in the order the search returned them');
});

test('searchContextBlock never exceeds its limit, however much text the results hold', () => {
    const huge = Array.from({ length: 3 }, (_, i) => RES(i, { text: 'z'.repeat(2000), title: 'T'.repeat(200) }));
    assert.ok(searchContextBlock(huge).length <= SEARCH_CONTEXT_MAX_CHARS);
    assert.ok(searchContextBlock(Array.from({ length: 50 }, (_, i) => RES(i, { text: 'z'.repeat(2000) }))).length <= SEARCH_CONTEXT_MAX_CHARS, 'even if more results than expected arrive');
    assert.equal(SEARCH_CONTEXT_MAX_CHARS, 7000);
});

test('sourcesFromResults gives the pages the model was shown, as url and title', () => {
    assert.deepEqual(sourcesFromResults([RES(1), RES(2, { title: '' })]), [{ url: 'https://example.com/1', title: 'Title 1' }, { url: 'https://example.com/2', title: '' }]);
    assert.deepEqual(sourcesFromResults(null), []);
});

test('buildMessages puts the search block in the user turn, with only a standing rule in the one system message', () => {
    const block = searchContextBlock([RES(1)]);
    const msgs = buildMessages({ systemPrompt: 'Be brief.', history: [], text: 'q', searchContext: block });
    assert.equal(msgs.filter((m) => m.role === 'system').length, 1, 'one system message');
    const sys = msgs[0].content;
    assert.ok(sys.startsWith(PLATFORM_INSTRUCTION));
    assert.ok(sys.indexOf('Be brief.') < sys.indexOf(SEARCH_STANDING_INSTRUCTION));
    assert.ok(!sys.includes('Title 1'), 'web text never has the authority of the system message');
    assert.deepEqual(msgs.at(-1), { role: 'user', content: `q\n\n${block}` });
    assert.equal(buildMessages({ systemPrompt: '', history: [], text: 'q' })[0].content, PLATFORM_INSTRUCTION, 'no search, no change');
    assert.deepEqual(buildMessages({ systemPrompt: '', history: [], text: 'q' }).at(-1), { role: 'user', content: 'q' });
    const withImage = buildMessages({ systemPrompt: '', history: [], text: 'q', images: ['https://img/1'], searchContext: block }).at(-1);
    assert.deepEqual(withImage.content[0], { type: 'text', text: `q\n\n${block}` }, 'with an image the block joins the text part');
    assert.equal(withImage.content.length, 2);
});

test('rowOptions: a capped row offers Web search only when a search key is configured; a plugin row always does', () => {
    const row = { credits_5s: 1, chat_web_extra_credits: 2 };
    assert.deepEqual(rowOptions({ ...row, chat_web_engine: 'plugin' }).web, { extra_credits: 2 });
    assert.deepEqual(rowOptions(row).web, { extra_credits: 2 }, 'a row from before the column existed is a plugin row');
    assert.equal(rowOptions({ ...row, chat_web_engine: 'capped' }).web, null);
    assert.equal(rowOptions({ ...row, chat_web_engine: 'capped' }, { searchConfigured: false }).web, null);
    assert.deepEqual(rowOptions({ ...row, chat_web_engine: 'capped' }, { searchConfigured: true }).web, { extra_credits: 2 });
});

test('selectChatModels retries without the engine column only when the database says that column does not exist', async () => {
    const missing = () => Object.assign(new Error('select(model_catalog) failed: 400'), { status: 400, body: '{"code":"42703","message":"column model_catalog.chat_web_engine does not exist"}' });
    const q = { columns: 'id,name,chat_web_extra_credits,chat_web_engine,chat_images_extra_credits', filter: 'active=eq.true' };
    const seen = [];
    const rows = await selectChatModels(async (t, query) => { seen.push(query.columns); if (query.columns.includes('chat_web_engine')) throw missing(); return [{ id: 'a' }]; }, q, {});
    assert.deepEqual(rows, [{ id: 'a' }]);
    assert.deepEqual(seen, [q.columns, 'id,name,chat_web_extra_credits,chat_images_extra_credits'], 'the second try keeps every other column and the filter');
    // Anything else is a real failure and is not swallowed.
    for (const err of [Object.assign(new Error('x'), { status: 500, body: 'chat_web_engine' }), Object.assign(new Error('x'), { status: 400, body: 'column foo does not exist' }), new Error('transport')]) {
        await assert.rejects(selectChatModels(async () => { throw err; }, q, {}), (e) => e === err);
    }
    // No retry loop: if the second try also fails, that error is what comes out.
    let n = 0;
    await assert.rejects(selectChatModels(async () => { n++; throw missing(); }, { columns: 'id,chat_web_engine' }, {}));
    assert.equal(n, 2);
    assert.deepEqual(await selectChatModels(async () => [{ id: 'ok' }], q, {}), [{ id: 'ok' }], 'the normal case is one call');
});

test('the Studio offer sits after the platform line and before the person\'s own instructions, and only when given', () => {
    const one = buildMessages({ systemPrompt: 'Be brief.', history: [], text: 'q', locale: 'de', studioOffer: 'OFFER' })[0].content.split('\n\n');
    assert.equal(one[0], PLATFORM_INSTRUCTION);
    assert.match(one[1], /German/);
    assert.deepEqual(one.slice(2), ['OFFER', 'Be brief.']);
    assert.equal(buildMessages({ systemPrompt: '', history: [], text: 'q', studioOffer: '' })[0].content, PLATFORM_INSTRUCTION);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { browserStorage, mount } from './helpers/musicSongWindow.mjs';

const PRICE = 16;
const SONG = { id: '11111111-1111-4111-8111-111111111111', version_id: '22222222-2222-4222-8222-222222222222', title: 'Night Train' };
const OTHER = { id: '33333333-3333-4333-8333-333333333333', version_id: '44444444-4444-4444-8444-444444444444', title: 'Morning Sun' };
const AGAIN = 'Send the same press again';
const FALSE_CLAIM = /No unconfirmed spend was made/;

const TOOLS = [
  { tool: 'Cover', file: 'MusicCoverDialog', review: 'Review exact Cover quote' },
  { tool: 'Extend', file: 'MusicExtendDialog', review: 'Review exact Extend quote' },
  { tool: 'Replace a section', file: 'MusicReplaceSectionDialog', review: 'Review exact replacement quote' },
  { tool: 'Add a section', file: 'MusicAddSectionDialog', review: 'Review exact Add Section quote' },
  { tool: 'Mashup', file: 'MusicRemixDialog', props: { kind: 'mashup' }, review: 'Review the Mashup price' },
  { tool: 'Sample', file: 'MusicRemixDialog', props: { kind: 'sample' }, review: 'Review the Sample price' },
  { tool: 'Get stems', file: 'MusicStemDialog', review: 'Review exact stem quote' },
  { tool: 'Isolate', file: 'MusicTargetStemDialog', review: 'Review exact isolation quote' },
  { tool: 'Add vocals', file: 'MusicTrackAddDialog', review: 'Review exact two-stage quote' },
];

const failure = (code, status) => Object.assign(new Error(code), { code, status });
const lost = () => failure('network_error');

/** The shop as the server runs it: one debit per key, and the same key answers with the order it already made. */
function shop() {
  const quotes = new Map();
  const orders = new Map();
  const next = [];
  const state = { spent: 0, sent: [], asked: [], statusFails: false, holding: null };
  const order = (body) => {
    const earlier = orders.get(body.idempotency_key);
    if (earlier && earlier.quote !== body.quote_id) throw failure('idempotency_conflict', 409);
    if (earlier) return { ...earlier.answer, idempotent: true };
    if (!quotes.has(body.quote_id)) throw failure('not_found', 404);
    if (quotes.get(body.quote_id).used) throw failure('quote_already_used', 409);
    quotes.get(body.quote_id).used = true;
    state.spent += PRICE;
    const id = crypto.randomUUID();
    const answer = { generation_id: id, request_id: id, job_id: id, state: 'queued', candidates: [{ ordinal: 1, label: 'A', job_id: id, state: 'queued' }], balance_after: 100 - state.spent };
    orders.set(body.idempotency_key, { quote: body.quote_id, answer });
    return answer;
  };
  return Object.assign(state, {
    orders,
    /** What happens to the next order: 'lose the reply', 'never arrives', an error to refuse it with, or a strange body. */
    then: (...steps) => next.push(...steps),
    holdPrice() { let release; state.holding = new Promise((resolve) => { release = resolve; }); return () => { state.holding = null; release(); }; },
    async fetch(path, init) {
      if (!init) {
        if (path.startsWith('/music/songs?')) return { songs: [SONG, OTHER] };
        if (state.statusFails) throw lost();
        const id = path.split('/').pop();
        return { id, state: path.includes('/generations/') ? 'succeeded' : 'ready', candidates: [{ ordinal: 1, label: 'A', job_id: id, state: 'ready', audio_url: '/a' }] };
      }
      const body = JSON.parse(init.body);
      if (!body.idempotency_key) {
        state.asked.push(body);
        await state.holding;
        const quote = { quote_id: crypto.randomUUID(), total_credits: PRICE, credits_per_candidate: 8, balance: 100, balance_after: 84, affordable: true, source_duration_seconds: 30, start_seconds: 1, end_seconds: 2, expires_at: new Date(Date.now() + 300_000).toISOString() };
        quotes.set(quote.quote_id, { used: false });
        return quote;
      }
      init.beforeSend?.();
      state.sent.push(body);
      const step = next.shift();
      if (step === 'never arrives') throw lost();
      if (step instanceof Error) throw step;
      const answer = order(body);
      if (step === 'lose the reply') throw lost();
      return step && typeof step === 'object' ? step.body : answer;
    },
  });
}

const CONFIRM = /^Confirm /;
const open = (t, { file, props }, server, rest = {}) => mount(t, `app/veyrnox/_components/music/${file}.jsx`, file, { song: SONG, onClose() {}, onSaved() {}, ...props }, { gatewayFetch: server.fetch, ...rest });

async function price(view, { review }, text = 'Dream pop with warm drums') {
  await view.fill(text);
  await view.press(review);
}
async function buy(view, tool) { await price(view, tool); await view.press(CONFIRM); }
/** What a person does next: takes the offer to send the same press again, or starts over when there is none. */
async function tryAgain(view, tool) { if (view.canPress(AGAIN)) await view.press(AGAIN); else await buy(view, tool); }

for (const tool of TOOLS) {
  test(`${tool.tool}: a lost answer, then a fresh window, is charged once`, async (t) => {
    const server = shop();
    const storage = browserStorage();
    const first = await open(t, tool, server, { storage });
    server.then('lose the reply');
    await buy(first, tool);
    const said = first.text();
    first.close();

    const second = await open(t, tool, server, { storage });
    await tryAgain(second, tool);

    assert.equal(server.spent, PRICE, 'credits spent');
    assert.equal(server.orders.size, 1);
    assert.doesNotMatch(said, FALSE_CLAIM);
    assert.equal(second.canPress(tool.review), false, 'the finished order is shown, not an empty form');
  });

  test(`${tool.tool}: what is paid for is what the window shows`, async (t) => {
    const count = (await open(t, tool, shop()).then(async (view) => { await view.fill('Dream pop'); return view.fields(); })).length;
    for (let i = 0; i < count; i += 1) {
      const server = shop();
      const view = await open(t, tool, server);
      await view.fill('Dream pop');
      const priced = view.shown();
      const release = server.holdPrice();
      await view.press(tool.review);
      await view.change(view.fields()[i]);
      release();
      await view.settle();
      if (view.canPress(CONFIRM)) assert.deepEqual(view.shown(), priced, `field ${i + 1} changed under the price`);
      view.close();
    }
  });
}

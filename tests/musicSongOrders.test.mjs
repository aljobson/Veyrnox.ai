import test from 'node:test';
import assert from 'node:assert/strict';
import { browserStorage, mount } from './helpers/musicSongWindow.mjs';
import { clearChatLocal } from '../app/veyrnox/_lib/chatLocal.js';

const PRICE = 16;
const WORDS = 'Dream pop with warm drums';
const SONG = { id: '11111111-1111-4111-8111-111111111111', version_id: '22222222-2222-4222-8222-222222222222', title: 'Night Train' };
const OTHER = { id: '33333333-3333-4333-8333-333333333333', version_id: '44444444-4444-4444-8444-444444444444', title: 'Morning Sun' };
const CONFIRM = /^Confirm /;
const AGAIN = /^Send the same press again · 16 Credits$/;
const FALSE_CLAIM = /No unconfirmed spend was made|Nothing was charged/;

const TOOLS = [
  { tool: 'Cover', file: 'MusicCoverDialog', review: 'Review exact Cover quote', done: /Cover pair finished.*\[player\]/ },
  { tool: 'Extend', file: 'MusicExtendDialog', review: 'Review exact Extend quote', done: /Extension pair finished.*\[player\]/ },
  { tool: 'Replace a section', file: 'MusicReplaceSectionDialog', review: 'Review exact replacement quote', done: /\[player\].*Use alternative A as current/ },
  { tool: 'Add a section', file: 'MusicAddSectionDialog', review: 'Review exact Add Section quote', done: /Section pair finished.*\[player\]/ },
  { tool: 'Mashup', file: 'MusicRemixDialog', props: { kind: 'mashup' }, review: 'Review the Mashup price', done: /Mashup pair finished.*\[player\]/ },
  { tool: 'Sample', file: 'MusicRemixDialog', props: { kind: 'sample' }, review: 'Review the Sample price', done: /Sample pair finished.*\[player\]/ },
  { tool: 'Get stems', file: 'MusicStemDialog', review: 'Review exact stem quote', done: /Prepare private ZIP download/ },
  { tool: 'Isolate', file: 'MusicTargetStemDialog', choose: (view) => view.change(view.fields()[0]), review: 'Review exact isolation quote', done: /vocals separation.*Prepare target \+ residual WAVs/ },
  { tool: 'Add vocals', file: 'MusicTrackAddDialog', choose: (view) => view.press('Add instrumental'), review: 'Review exact two-stage quote', done: /Instrumental part.*Prepare generated part/ },
];
const COVER = TOOLS[0];

const failure = (code, status) => Object.assign(new Error(code), { code, status });
/** What can happen to an order on its way. Each is handed the shop's own answer, still to be asked for. */
const replyLost = (order) => { order(); throw failure('network_error'); };
const neverArrives = () => { throw failure('network_error'); };
const refuse = (code, status) => () => { throw failure(code, status); };
const acceptedBut = (code, status) => (order) => { order(); throw failure(code, status); };
/** A request that stays on its way until the test lets it arrive. */
function held(step = (order) => order()) {
  let arrive;
  const arrived = new Promise((resolve) => { arrive = resolve; });
  return { step: async (order) => { await arrived; return step(order); }, arrive };
}

/** The shop as the server runs it: one debit per key, and a repeated key is told about the order it already made. */
function shop() {
  const quotes = new Map();
  const orders = new Map();
  const next = [];
  const state = { spent: 0, sent: [], statusFails: false, holding: null, signedOut: false };
  const order = ({ quote_id: quote, idempotency_key: key }) => {
    const earlier = orders.get(key);
    if (earlier && earlier.quote !== quote) throw failure('idempotency_conflict', 409);
    if (earlier) return { ...earlier.answer, state: earlier.finished, idempotent: true };
    if (!quotes.has(quote)) throw failure('not_found', 404);
    if (quotes.get(quote).used) throw failure('quote_already_used', 409);
    quotes.get(quote).used = true;
    state.spent += PRICE;
    const id = crypto.randomUUID();
    const answer = { generation_id: id, request_id: id, job_id: id, state: 'queued', candidates: [{ ordinal: 1, label: 'A', job_id: id, state: 'queued' }] };
    orders.set(key, { quote, answer, finished: /^(stems|target-stem|track-add)/.test(key) ? 'ready' : 'succeeded' });
    return answer;
  };
  return Object.assign(state, {
    orders,
    then: (...steps) => next.push(...steps),
    holdPrice() { let release; state.holding = new Promise((resolve) => { release = resolve; }); return () => { state.holding = null; release(); }; },
    async fetch(path, init) {
      if (!init) {
        if (path.startsWith('/music/songs?')) return { songs: [SONG, OTHER] };
        if (state.statusFails) throw failure('network_error');
        const id = path.split('/').pop();
        const { quote, finished } = [...orders.values()].find((made) => made.answer.request_id === id);
        const { instrument, mode } = quotes.get(quote).asked;
        return { id, instrument, mode, state: finished, candidates: [{ ordinal: 1, label: 'A', job_id: id, version_id: id, state: 'ready', audio_url: '/a' }] };
      }
      const body = JSON.parse(init.body);
      if (!body.idempotency_key) {
        await state.holding;
        const quote = { quote_id: crypto.randomUUID(), total_credits: PRICE, credits_per_candidate: 8, balance: 100, balance_after: 84, affordable: true, source_duration_seconds: 30, start_seconds: 1, end_seconds: 2, expires_at: new Date(Date.now() + 300_000).toISOString() };
        quotes.set(quote.quote_id, { used: false, asked: body });
        return quote;
      }
      if (state.signedOut) throw failure('no_token', 401);
      init.beforeSend?.();
      state.sent.push(body);
      const step = next.shift();
      return step ? step(() => order(body)) : order(body);
    },
  });
}

const open = (t, { file, props }, server, { song = SONG, ...rest } = {}) => mount(t, `app/veyrnox/_components/music/${file}.jsx`, file, { song, onClose() {}, onSaved() {}, ...props }, { gatewayFetch: server.fetch, ...rest });
async function price(view, { choose, review }, text = WORDS) { await choose?.(view); await view.fill(text); await view.press(review); }
async function buy(view, tool, text) { await price(view, tool, text); await view.press(CONFIRM); }
/** What a person does next: takes the offer to send the same press again, or starts over when there is none. */
async function tryAgain(view, tool) { if (view.canPress(AGAIN)) await view.press(AGAIN); else await buy(view, tool); }

for (const tool of TOOLS) {
  test(`${tool.tool}: a lost answer, then a fresh window, is charged once and shows the finished order`, async (t) => {
    const server = shop();
    const storage = browserStorage();
    const first = await open(t, tool, server, { storage });
    server.then(replyLost);
    await buy(first, tool);
    const said = first.text();
    assert.deepEqual([first.fields().length, first.canPress(CONFIRM)], [0, false], 'nothing else can be ordered while this one waits');
    first.close();

    const second = await open(t, tool, server, { storage });
    await tryAgain(second, tool);
    await second.tick();

    assert.equal(server.spent, PRICE, 'credits spent');
    assert.equal(server.orders.size, 1);
    assert.doesNotMatch(said, FALSE_CLAIM);
    assert.match(second.text(), tool.done);
  });

  test(`${tool.tool}: what is paid for is what the window shows`, async (t) => {
    const { length } = await open(t, tool, shop()).then(async (view) => { await view.fill(WORDS); return view.fields(); });
    assert.ok(length > 0);
    for (let i = 0; i < length; i += 1) {
      const server = shop();
      const view = await open(t, tool, server);
      await view.fill(WORDS);
      const priced = view.shown();
      const release = server.holdPrice();
      await view.press(tool.review);
      await view.change(view.fields()[i]);
      release();
      await view.settle();
      assert.ok(view.canPress(CONFIRM));
      assert.deepEqual(view.shown(), priced, `field ${i + 1} changed under the price`);
      await view.change(view.fields()[i]);
      assert.equal(view.canPress(CONFIRM), false, `field ${i + 1} changed and the old price is still for sale`);
      view.close();
    }
  });

  test(`${tool.tool}: an order accepted after its window was closed is offered back, not sold again`, async (t) => {
    const server = shop();
    const storage = browserStorage();
    const request = held();
    server.then(request.step);
    const first = await open(t, tool, server, { storage });
    await buy(first, tool);
    first.close();
    request.arrive();
    await first.settle();
    assert.equal(server.spent, PRICE);

    const second = await open(t, tool, server, { storage });
    await tryAgain(second, tool);
    await second.tick();

    assert.equal(server.spent, PRICE, 'credits spent');
    assert.match(second.text(), tool.done);
  });
}

test('a lost order says what it was for, and is gone once its result is shown', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const first = await open(t, COVER, server, { storage });
  server.then(replyLost);
  await buy(first, COVER);
  assert.match(first.text(), /We could not confirm your last press/);
  assert.match(first.text(), /Send the same press again to find out/);
  assert.match(first.text(), new RegExp(WORDS));
  await first.press(AGAIN);
  await first.tick();
  assert.match(first.text(), COVER.done);

  const next = await open(t, COVER, server, { storage });
  assert.equal(next.canPress(AGAIN), false);
  await buy(next, COVER, 'A second cover, on purpose');
  assert.equal(server.spent, 2 * PRICE);
});

for (const [name, answer] of Object.entries({
  'the server cannot say': acceptedBut('pair_acceptance_unknown', 503),
  'the database stops answering': acceptedBut('service_unavailable', 503),
  'the server fails': acceptedBut('gateway_error', 500),
  'something in between answers instead': acceptedBut('gateway_error', 403),
  'the person signs out first': acceptedBut('account_changed', 409),
  'the answer cannot be read': (order) => { order(); return null; },
})) {
  test(`an order is kept when ${name}`, async (t) => {
    const server = shop();
    const view = await open(t, COVER, server);
    server.then(answer);
    await buy(view, COVER);
    assert.doesNotMatch(view.text(), FALSE_CLAIM);
    await view.press(AGAIN);
    assert.equal(server.spent, PRICE);
  });
}

for (const [code, status] of [['insufficient_balance', 402], ['concurrency_limit', 409], ['quote_expired', 409], ['rate_limited', 429], ['plan_unavailable', 503], ['model_unavailable', 503], ['format_unavailable', 503], ['provider_admission_paused', 503]]) {
  test(`an order the server turned down (${code}) is not kept, and its old price is taken off`, async (t) => {
    const server = shop();
    const storage = browserStorage();
    const view = await open(t, COVER, server, { storage });
    server.then(refuse(code, status));
    await buy(view, COVER);
    assert.equal(view.canPress(AGAIN), false);
    assert.equal(view.canPress(CONFIRM), false);
    assert.ok(view.canPress(COVER.review), 'the words are still there to price again');
    assert.equal(storage.length, 0);
  });
}

// The first request can still be running when the repeat is answered, so a refusal that may pass proves nothing about it.
for (const [code, status] of [['source_duration_unavailable', 400], ['insufficient_balance', 402], ['concurrency_limit', 409], ['rate_limited', 429], ['unauthenticated', 401], ['account_changed', 409], ['source_unavailable', 400], ['music_cover_unavailable', 404], ['plan_unavailable', 503]]) {
  test(`a lost order outlives a repeat answered ${code}`, async (t) => {
    const server = shop();
    const storage = browserStorage();
    const view = await open(t, COVER, server, { storage });
    let first;
    server.then((order) => { first = order; throw failure('network_error'); }, refuse(code, status));
    await buy(view, COVER);
    await view.press(AGAIN);
    assert.match(view.text(), /No clear answer yet/);
    first();
    view.close();
    const later = await open(t, COVER, server, { storage });
    await tryAgain(later, COVER);
    assert.equal(server.spent, PRICE);
  });
}

for (const [code, status] of [['quote_expired', 409], ['quote_stale', 409], ['revision_conflict', 409], ['source_changed', 409], ['not_found', 404]]) {
  test(`a repeat answered ${code} can never be bought, so the form comes back`, async (t) => {
    const server = shop();
    const storage = browserStorage();
    const view = await open(t, COVER, server, { storage });
    server.then(neverArrives, refuse(code, status));
    await buy(view, COVER);
    await view.press(AGAIN);
    assert.equal(server.spent, 0);
    assert.equal(storage.length, 0);
    assert.ok(view.canPress(COVER.review));
  });
}

test('a late refusal of the first press does not end an order that was sent again', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const first = held(refuse('rate_limited', 429));
  const repeat = held();
  server.then(first.step, repeat.step);
  const one = await open(t, COVER, server, { storage });
  await buy(one, COVER);
  one.close();
  const two = await open(t, COVER, server, { storage });
  await two.press(AGAIN);
  first.arrive();
  await one.settle();
  two.close();
  repeat.arrive();
  await two.settle();
  assert.equal(server.spent, PRICE);

  const later = await open(t, COVER, server, { storage });
  await tryAgain(later, COVER);
  assert.equal(server.spent, PRICE, 'credits spent');
});

test('an order sent again is kept again, even after another window dropped it', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const repeat = held();
  server.then(neverArrives, neverArrives, repeat.step);
  const one = await open(t, COVER, server, { storage });
  await buy(one, COVER);
  const two = await open(t, COVER, server, { storage });
  await two.press(AGAIN);
  await two.press('Start over');
  await one.press(AGAIN);
  one.close();
  repeat.arrive();
  await one.settle();

  const later = await open(t, COVER, server, { storage });
  await tryAgain(later, COVER);
  assert.equal(server.spent, PRICE, 'credits spent');
});

test('a late refusal of a dropped order leaves the order that replaced it alone', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const dropped = held(refuse('rate_limited', 429));
  server.then(dropped.step, neverArrives, replyLost);
  const one = await open(t, COVER, server, { storage });
  await buy(one, COVER);
  const two = await open(t, COVER, server, { storage });
  await two.press(AGAIN);
  await two.press('Start over');
  await buy(two, COVER);
  two.close();
  dropped.arrive();
  await one.settle();

  const later = await open(t, COVER, server, { storage });
  await tryAgain(later, COVER);
  assert.equal(server.spent, PRICE, 'credits spent');
});

test('a window still showing a dropped order shows the newer one instead of pushing it out', async (t) => {
  const server = shop();
  const storage = browserStorage();
  server.then(neverArrives, neverArrives, replyLost);
  const one = await open(t, COVER, server, { storage });
  await buy(one, COVER);
  const two = await open(t, COVER, server, { storage });
  await two.press(AGAIN);
  await two.press('Start over');
  await buy(two, COVER, 'Loud punk');
  two.close();

  await one.press(AGAIN);
  assert.equal(server.sent.length, 3, 'the old order is not sent');
  assert.match(one.text(), /Loud punk/);
  await one.press(AGAIN);
  assert.equal(server.spent, PRICE, 'credits spent');
});

test('a second window sends nothing while an order waits, and shows that order instead of its own', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const one = await open(t, COVER, server, { storage });
  const two = await open(t, COVER, server, { storage });
  await price(two, COVER, 'Loud punk');
  server.then(neverArrives);
  await buy(one, COVER);

  await two.press(CONFIRM);
  assert.equal(server.sent.length, 1);
  assert.match(two.text(), new RegExp(WORDS));
  assert.doesNotMatch(two.text(), /Loud punk/);
  await two.press(AGAIN);
  assert.equal(server.spent, PRICE);
  assert.equal(server.orders.size, 1);
});

test('a lost order stays with its account, its song and its tool', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const view = await open(t, COVER, server, { storage });
  server.then(replyLost);
  await buy(view, COVER);
  for (const [tool, place] of [[COVER, { account: 'account-2' }], [COVER, { song: OTHER }], [TOOLS[1], {}]]) {
    assert.equal((await open(t, tool, server, { storage, ...place })).canPress(AGAIN), false);
  }
  assert.ok((await open(t, COVER, server, { storage })).canPress(AGAIN));
});

test('signing out takes the words of a lost order out of this browser and keeps the order', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const view = await open(t, COVER, server, { storage });
  server.then(replyLost);
  await buy(view, COVER);
  view.close();
  clearChatLocal(storage);

  const left = Array.from({ length: storage.length }, (_, i) => storage.getItem(storage.key(i)));
  assert.doesNotMatch(left.join(), new RegExp(WORDS));
  const later = await open(t, COVER, server, { storage });
  await later.press(AGAIN);
  assert.equal(server.spent, PRICE);
});

test('a press that never left this browser is not kept as an order, and a repeat that never left keeps the one before', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const view = await open(t, COVER, server, { storage });
  server.signedOut = true;
  await buy(view, COVER);
  assert.equal(storage.length, 0);
  assert.equal(view.canPress(AGAIN), false);

  server.signedOut = false;
  server.then(replyLost);
  await buy(view, COVER);
  server.signedOut = true;
  await view.press(AGAIN);
  assert.doesNotMatch(view.text(), FALSE_CLAIM);
  server.signedOut = false;
  await view.press(AGAIN);
  assert.equal(server.spent, PRICE);
});

test('a repeat on its way cannot be sent again or given up', async (t) => {
  const server = shop();
  const view = await open(t, COVER, server);
  const repeat = held();
  server.then(neverArrives, neverArrives, repeat.step);
  await buy(view, COVER);
  await view.press(AGAIN);
  await view.press(AGAIN);
  assert.equal(view.canPress(/^Checking/), false);
  assert.equal(view.canPress('Start over'), false);
  assert.doesNotMatch(view.text(), /No clear answer yet/);
  repeat.arrive();
  await view.settle();
  assert.equal(server.spent, PRICE);
});

test('an order this browser cannot keep is not sent, and the window says why', async (t) => {
  const server = shop();
  const view = await open(t, COVER, server, { storage: browserStorage({ limit: 0 }) });
  await buy(view, COVER);
  assert.equal(server.sent.length, 0);
  assert.match(view.text(), /Allow site storage and try again/);
});

test('an order whose words do not fit in this browser leaves nothing behind that looks sent', async (t) => {
  const server = shop();
  const storage = browserStorage({ limit: 400 });
  const view = await open(t, COVER, server, { storage });
  await buy(view, COVER, 'la '.repeat(200));
  assert.equal(server.sent.length, 0);
  assert.equal((await open(t, COVER, server, { storage })).canPress(AGAIN), false);
});

test('a repeat this browser cannot keep is not sent, and can be tried again', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const view = await open(t, COVER, server, { storage });
  server.then(replyLost);
  await buy(view, COVER);
  storage.limit = 0;
  await view.press(AGAIN);
  assert.equal(server.sent.length, 1);
  assert.match(view.text(), /Allow site storage and try again/);
  storage.limit = Infinity;
  await view.press(AGAIN);
  assert.equal(server.spent, PRICE);
  assert.doesNotMatch(view.text(), /Allow site storage/);
});

test('the keyboard is moved to the notice each time it has something new to say', async (t) => {
  const server = shop();
  const view = await open(t, COVER, server);
  server.then(replyLost, neverArrives);
  await buy(view, COVER);
  assert.equal(view.focused(), 'We could not confirm your last press');
  await view.press(AGAIN);
  assert.match(view.text(), /No clear answer yet/);
  assert.equal(view.focused(), 'We could not confirm your last press');
});

test('a person is never stuck behind an order with no clear answer', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const view = await open(t, COVER, server, { storage });
  server.then(neverArrives, neverArrives);
  await buy(view, COVER);
  assert.equal(view.canPress('Start over'), false, 'sending the same press again comes first');
  await view.press(AGAIN);
  view.answer(false);
  await view.press('Start over');
  assert.match(view.asked(), /you will pay for a second one/);
  assert.ok(view.canPress(AGAIN), 'a second thought keeps the order');
  view.answer(true);
  await view.press('Start over');
  assert.equal(storage.length, 0);
  await buy(view, COVER);
  assert.equal(server.spent, PRICE);
});

test('an accepted order is never reported as failed when its progress cannot be read', async (t) => {
  const server = shop();
  server.statusFails = true;
  const view = await open(t, COVER, server);
  await buy(view, COVER);
  await view.tick();
  assert.match(view.text(), /Creating two cover variations/);
  assert.doesNotMatch(view.text(), FALSE_CLAIM);
  server.statusFails = false;
  await view.tick();
  assert.match(view.text(), COVER.done);
});

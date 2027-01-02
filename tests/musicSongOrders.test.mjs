import test from 'node:test';
import assert from 'node:assert/strict';
import { OTHER, PRICE, SONG, acceptedBut, failure, held, neverArrives, refuse, replyLost, shop } from './helpers/musicSongShop.mjs';
import { browserStorage, mount } from './helpers/musicSongWindow.mjs';
import { clearChatLocal } from '../app/veyrnox/_lib/chatLocal.js';

const WORDS = 'Dream pop with warm drums';
const CONFIRM = /^Confirm /;
const AGAIN = /^Send the same press again · 16 Credits$/;
const FALSE_CLAIM = /No unconfirmed spend was made|nothing was charged/i;

const TOOLS = [
  { tool: 'Cover', file: 'MusicCoverDialog', review: 'Review exact Cover quote', done: /Cover pair finished.*\[player\]/ },
  { tool: 'Extend', file: 'MusicExtendDialog', review: 'Review exact Extend quote', done: /Extension pair finished.*\[player\]/ },
  { tool: 'Replace a section', file: 'MusicReplaceSectionDialog', review: 'Review exact replacement quote', done: /\[player\].*Use alternative A as current/ },
  { tool: 'Add a section', file: 'MusicAddSectionDialog', review: 'Review exact Add Section quote', done: /Section pair finished.*\[player\]/ },
  { tool: 'Mashup', file: 'MusicRemixDialog', props: { kind: 'mashup' }, review: 'Review the Mashup price', done: /Mashup pair finished.*\[player\]/ },
  { tool: 'Sample', file: 'MusicRemixDialog', props: { kind: 'sample' }, review: 'Review the Sample price', done: /Sample pair finished.*\[player\]/ },
  { tool: 'Get stems', file: 'MusicStemDialog', review: 'Review exact stem quote', done: /Prepare private ZIP download/ },
  { tool: 'Isolate', file: 'MusicTargetStemDialog', choose: (view) => view.change(view.fields()[0]), review: 'Review exact isolation quote', never: /guitar separation/, done: /vocals separation.*Prepare target \+ residual WAVs/ },
  { tool: 'Add vocals', file: 'MusicTrackAddDialog', choose: (view) => view.press('Add instrumental'), review: 'Review exact two-stage quote', never: /Vocal part/, done: /Instrumental part.*Prepare generated part/ },
];
const COVER = TOOLS[0];

const open = (t, { file, props }, server, { song = SONG, ...rest } = {}) => mount(t, `app/veyrnox/_components/music/${file}.jsx`, file, { song, onClose() {}, onSaved() {}, ...props }, { gatewayFetch: server.fetch, ...rest });
async function price(view, { choose, review }, text = WORDS) { await choose?.(view); await view.fill(text); await view.press(review); }
async function buy(view, tool, text) { await price(view, tool, text); await view.press(CONFIRM); }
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
    if (tool.never) assert.doesNotMatch(second.text(), tool.never, 'names a part that was not bought');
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

test('a refusal that arrives after another window bought the same order does not say that nothing was bought', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const first = held(refuse('rate_limited', 429));
  server.then(first.step);
  const one = await open(t, COVER, server, { storage });
  await buy(one, COVER);
  await (await open(t, COVER, server, { storage })).press(AGAIN);
  first.arrive();
  await one.settle();
  assert.doesNotMatch(one.text(), FALSE_CLAIM);
  assert.match(one.text(), /settled in another tab. Look in your songs/);
  await one.press(CONFIRM);
  await one.tick();
  assert.equal(server.spent, PRICE, 'credits spent');
  assert.match(one.text(), COVER.done);
});

for (const [settled, step, bought] of [['was told it is refused', refuse('insufficient_balance', 402), 0], ['showed it accepted', (order) => order(), 1]]) test(`an order is not sent from a second window once the first one ${settled}`, async (t) => {
  const server = shop();
  const storage = browserStorage();
  const press = held(step);
  server.then(press.step);
  const one = await open(t, COVER, server, { storage });
  await buy(one, COVER);
  const two = await open(t, COVER, server, { storage });
  press.arrive();
  await one.settle();
  await two.press(AGAIN);
  assert.deepEqual([server.sent.length, server.spent], [1, bought * PRICE]);
  assert.match(two.text(), /settled in another tab. Look in your songs/);
  assert.match(two.focused(), /settled in another tab/);
  assert.equal(two.canPress(AGAIN), false);
  await buy(two, COVER);
  assert.doesNotMatch(two.text(), /settled in another tab/);
});

test('an order given up in one window is not sent from another', async (t) => {
  const server = shop();
  const storage = browserStorage();
  server.then(neverArrives, neverArrives);
  const one = await open(t, COVER, server, { storage });
  await buy(one, COVER);
  const two = await open(t, COVER, server, { storage });
  await two.press(AGAIN);
  await two.press('Start over');
  await one.press(AGAIN);
  assert.equal(server.sent.length, 2);
  assert.match(one.text(), /settled in another tab/);
});

test('a price that was sent before is never said to be unspent, whatever brought it back', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const atTheDoor = refuse('rate_limited', 429);
  const one = await open(t, COVER, server, { storage });
  server.then(neverArrives);
  await buy(one, COVER);
  await (await open(t, COVER, server, { storage })).press(AGAIN);
  await one.press(AGAIN);
  server.then(atTheDoor);
  await one.press(CONFIRM);
  assert.doesNotMatch(one.text(), FALSE_CLAIM, 'after another window settled it');

  server.then(atTheDoor);
  await one.press(AGAIN);
  await one.press('Start over');
  server.then(atTheDoor);
  await one.press(CONFIRM);
  assert.doesNotMatch(one.text(), FALSE_CLAIM, 'after Start over');
  await one.press(AGAIN);
  assert.equal(server.spent, PRICE, 'credits spent');
});

for (const [answered, step, bought] of [['refused', refuse('quote_expired', 409), 1], ['accepted', (order) => order(), 2]]) test(`a dropped order ${answered} late leaves the order that replaced it alone`, async (t) => {
  const server = shop();
  const storage = browserStorage();
  const dropped = held(step);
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
  assert.doesNotMatch(one.text(), FALSE_CLAIM);

  const later = await open(t, COVER, server, { storage });
  await tryAgain(later, COVER);
  assert.equal(server.spent, bought * PRICE, 'credits spent');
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
  assert.doesNotMatch(one.text(), /settled in another tab/);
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

test('an order is sent only for the account that opened its window', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const view = await open(t, COVER, server, { storage });
  await price(view, COVER);
  view.signInAs('account-2');
  await view.press(CONFIRM);
  assert.deepEqual([server.sent.length, storage.length], [0, 0]);

  view.signInAs('account-1');
  server.then(replyLost);
  await view.press(CONFIRM);
  view.signInAs('account-2');
  await view.press(AGAIN);
  assert.equal(server.sent.length, 1);
  view.signInAs('account-1');
  await view.press(AGAIN);
  assert.equal(server.spent, PRICE);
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
  assert.match(view.text(), /so it was not sent/);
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
  assert.match(view.text(), /so it was not sent/);
  assert.doesNotMatch(view.text(), FALSE_CLAIM);
  storage.limit = Infinity;
  await view.press(AGAIN);
  assert.equal(server.spent, PRICE);
  assert.doesNotMatch(view.text(), /so it was not sent/);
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

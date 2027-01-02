import test from 'node:test';
import assert from 'node:assert/strict';
import { AGAIN, CONFIRM, COVER, FALSE_CLAIM, SIGN_IN, TOOLS, WORDS, buy, open, price, tryAgain } from './helpers/musicSongOrder.mjs';
import { OTHER, PRICE, acceptedBut, failure, held, neverArrives, refuse, replyLost, shop } from './helpers/musicSongShop.mjs';
import { browserStorage } from './helpers/musicSongWindow.mjs';
import { clearChatLocal } from '../app/veyrnox/_lib/chatLocal.js';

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

for (const tool of TOOLS) {
  test(`${tool.tool}: when a price cannot be had after an order was given up, the window does not say that nothing was spent`, async (t) => {
    const server = shop();
    const view = await open(t, tool, server);
    server.then(replyLost, replyLost);
    await buy(view, tool);
    await view.press(AGAIN);
    await view.press('Start over');
    server.priceFails = failure('network_error');
    await price(view, tool, 'Loud punk');
    assert.equal(server.spent, PRICE);
    assert.match(view.text(), /could not be (completed|created)/);
    assert.doesNotMatch(view.text(), FALSE_CLAIM);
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
  'the server fails with a word of its own': acceptedBut('internal_error', 500),
  'the connection drops': acceptedBut('network_error', 0),
  'something in between answers instead': acceptedBut('gateway_error', 403),
  'the answer has no code of ours (phone)': acceptedBut('unknown', 404),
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

for (const [code, status] of [['insufficient_balance', 402], ['concurrency_limit', 409], ['quote_expired', 409], ['rate_limited', 429], ['plan_unavailable', 503], ['model_unavailable', 503], ['format_unavailable', 503], ['provider_admission_paused', 503], ['music_unavailable', 503]]) {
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
  assert.match(view.text(), SIGN_IN);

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

test('a press without a sign-in says so and is not kept as an order, and such a repeat keeps the one before', async (t) => {
  const server = shop();
  const storage = browserStorage();
  const view = await open(t, COVER, server, { storage });
  server.signedOut = true;
  await buy(view, COVER);
  assert.equal(storage.length, 0);
  assert.equal(view.canPress(AGAIN), false);
  assert.match(view.focused(), SIGN_IN, 'the sign-in window opens behind this one');

  server.signedOut = false;
  server.then(replyLost);
  await view.press(CONFIRM);
  assert.doesNotMatch(view.text(), SIGN_IN);
  server.signedOut = true;
  await view.press(AGAIN);
  assert.match(view.text(), SIGN_IN);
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

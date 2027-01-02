import test from 'node:test';
import assert from 'node:assert/strict';
import { AGAIN, CONFIRM, COVER, FALSE_CLAIM, GONE, WORDS, buy, open, price, tryAgain } from './helpers/musicSongOrder.mjs';
import { PRICE, held, neverArrives, refuse, replyLost, shop } from './helpers/musicSongShop.mjs';
import { browserStorage } from './helpers/musicSongWindow.mjs';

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
  assert.match(one.text(), GONE);
  assert.match(one.focused(), GONE);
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
  assert.match(two.text(), GONE);
  assert.match(two.focused(), GONE);
  assert.equal(two.canPress(AGAIN), false);
  await buy(two, COVER);
  assert.doesNotMatch(two.text(), GONE);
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
  assert.match(one.text(), GONE);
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

test('a window remembers every price it sent, not only the first or the last one', async (t) => {
  const server = shop();
  const storage = browserStorage();
  server.then(refuse('rate_limited', 429), replyLost, neverArrives, neverArrives, neverArrives);
  const one = await open(t, COVER, server, { storage });
  await buy(one, COVER);
  await buy(one, COVER);
  const two = await open(t, COVER, server, { storage });
  await two.press(AGAIN);
  await two.press('Start over');
  await buy(two, COVER, 'Loud punk');
  await one.press(AGAIN);
  await one.press(AGAIN);
  await one.press('Start over');

  server.then(refuse('rate_limited', 429));
  await one.press(CONFIRM);
  assert.match(one.text(), /No clear answer yet/);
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
  assert.equal(one.canPress(AGAIN), answered === 'refused', 'shows the order that waits now, or its own result');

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
  assert.doesNotMatch(one.text(), GONE);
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

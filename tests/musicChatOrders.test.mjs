import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPendingConfirmation, savePendingConfirmation } from '../app/veyrnox/_components/music/musicConfirmation.js';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { SAVED, chatShop, openChat } from './helpers/musicChatPage.mjs';
import { AGAIN, SIGN_IN } from './helpers/musicSongOrder.mjs';
import { PRICE, acceptedBut, failure, held, neverArrives, refuse, replyLost } from './helpers/musicSongShop.mjs';
import { browserStorage, walk } from './helpers/musicSongWindow.mjs';

const BRIEF = 'A slow song about rain';
const REVIEW = 'Review price';
const SEND = /^Send · /;
const NOT_CHARGED = /has not been confirmed|No new request was confirmed|No credits were spent/;

const open = (t, server, options) => openChat(t, server, { brief: BRIEF, ...options });
const type = ({ view }, words) => { view.fields().findLast(({ node }) => node.type === 'textarea').node.props.onChange({ target: { value: words } }); return view.settle(); };
async function order({ view }) { await view.press(REVIEW); await view.press(SEND); }
async function switchToCustom({ view }) {
  await view.press('Custom');
  await view.tick();
  await view.change(view.fields().find(({ node }) => node.props.type === 'checkbox'));
}

/** What a person does who got no answer: what Chat offers, or else the whole thing again. */
async function askAgain(page, before = () => {}) {
  if (page.view.canPress(AGAIN)) return page.view.press(AGAIN);
  await before();
  return order(page);
}

for (const [how, goOn] of Object.entries({
  'the page is reloaded': async (page, again) => { page.view.close(); await askAgain(await again()); },
  'Chat is open in another tab': async (page, again) => askAgain(await again()),
  'Custom is switched on and off': (page) => askAgain(page, async () => { await page.view.press('Custom'); await page.view.press('Custom'); }),
  'a word is changed': (page) => askAgain(page, () => type(page, `${BRIEF} and wind`)),
})) {
  test(`a song whose answer was lost is charged once when ${how}`, async (t) => {
    const server = chatShop();
    const storage = browserStorage();
    const page = await open(t, server, { storage });
    server.then(replyLost);
    await order(page);
    await goOn(page, () => open(t, server, { storage }));
    assert.equal(server.spent, PRICE, 'credits spent');
    assert.equal(server.orders.size, 1);
  });
}

test('after a lost answer Chat shows what was ordered and says that it may have gone through', async (t) => {
  const server = chatShop();
  const { view } = await open(t, server).then(async (page) => { server.then(replyLost); await order(page); return page; });
  assert.match(view.text(), /the order may have gone through/);
  assert.match(view.text(), new RegExp(BRIEF));
  assert.doesNotMatch(view.text(), NOT_CHARGED);
  assert.deepEqual([view.fields().length, view.canPress(REVIEW), view.canPress(SEND)], [0, false, false], 'nothing else can be ordered while this one waits');
  assert.equal(view.focused(), 'We could not confirm your last press');
  assert.deepEqual([...walk(view.tree)].map(({ node }) => node.type).filter((type) => /^h\d$/.test(type)), ['h1', 'h2'], 'headings');
});

test('a lost Custom song shows its title, lyrics and style, and no lyrics when it is instrumental', async (t) => {
  for (const instrumental of [false, true]) {
    const server = chatShop();
    const page = await open(t, server);
    await switchToCustom(page);
    if (instrumental) await page.view.press('Instrumental');
    server.then(replyLost);
    await order(page);
    const shown = Object.values(SAVED).filter((words) => page.view.text().includes(words));
    assert.deepEqual(shown, instrumental ? [SAVED.title, SAVED.styles] : Object.values(SAVED));
  }
});

test('sending the same press again plays the song that was bought, and the next song is a new order', async (t) => {
  const server = chatShop();
  const storage = browserStorage();
  const first = await open(t, server, { storage });
  server.then(replyLost);
  await order(first);
  first.view.close();

  const page = await open(t, server, { storage });
  await page.view.press(AGAIN);
  await page.view.tick();
  assert.match(page.view.text(), /\[player\]/);
  assert.equal(storage.length, 0);

  await type(page, 'A second song, on purpose');
  await order(page);
  assert.equal(server.spent, 2 * PRICE);
});

test('a lost order is shown while Chat loads its models, and offered again when they cannot be loaded', async (t) => {
  const server = chatShop();
  const storage = browserStorage();
  const first = await open(t, server, { storage });
  server.then(replyLost);
  await order(first);
  first.view.close();

  server.models = () => new Promise(() => {});
  const waiting = await open(t, server, { storage });
  assert.equal(waiting.view.focused(), 'We could not confirm your last press');
  waiting.view.close();

  server.models = () => { throw failure('network_error'); };
  const page = await open(t, server, { storage });
  await page.view.press(AGAIN);
  await page.view.tick();
  assert.equal(server.spent, PRICE);
  assert.match(page.view.text(), /\[player\]/);
});

test('the button waits while the same press is asked about', async (t) => {
  const server = chatShop();
  const { view } = await open(t, server).then(async (page) => { server.then(replyLost); await order(page); return page; });
  const answer = held();
  server.then(answer.step);
  await view.press(AGAIN);
  assert.equal(view.canPress(/^Checking/), false);
  assert.match(view.text(), /Checking/);
  answer.arrive();
  await view.settle();
  assert.equal(server.spent, PRICE);
});

test('an order is kept when the server cannot say whether it was taken', async (t) => {
  for (const [code, status] of [['pair_acceptance_unknown', 503], ['temporarily_unavailable', 502]]) {
    const server = chatShop();
    const page = await open(t, server);
    server.then(acceptedBut(code, status));
    await order(page);
    assert.doesNotMatch(page.view.text(), NOT_CHARGED);
    await page.view.press(AGAIN);
    assert.equal(server.spent, PRICE);
  }
});

for (const [code, status, says] of [
  ['music_unavailable', 503, /paused/], ['insufficient_balance', 402, /enough spendable credits/], ['concurrency_limit', 409, /already active/],
  ['quote_expired', 409, /quote expired/], ['quote_stale', 409, /model price changed/], ['rate_limited', 429, /too many requests/],
  ['daily_allowance_stale', 409, /daily allowance changed/],
]) {
  test(`an order that is turned down (${code}) is not kept, and Chat says why and takes the old price off`, async (t) => {
    const server = chatShop();
    const storage = browserStorage();
    const page = await open(t, server, { storage });
    server.then(refuse(code, status), refuse(code, status));
    for (let go = 0; go < 2; go += 1) {
      await order(page);
      assert.match(page.view.text(), says);
      assert.doesNotMatch(page.view.text(), NOT_CHARGED);
      assert.deepEqual([page.view.canPress(AGAIN), page.view.canPress(SEND), storage.length], [false, false, 0]);
    }
    await order(page);
    assert.equal(server.spent, PRICE);
    assert.equal(page.view.canPress(SEND), false, 'the price that was paid is off');
  });
}

for (const [code, status, newPrice] of [['quote_stale', 409, true], ['contract_stale', 409, true], ['draft_stale', 409, true], ['insufficient_balance', 402, false]]) {
  test(`a Custom song that is turned down (${code}) ${newPrice ? 'gets its new price at once' : 'waits for the person to ask its price again'}`, async (t) => {
    const server = chatShop();
    const storage = browserStorage();
    const page = await open(t, server, { storage });
    await switchToCustom(page);
    server.then(refuse(code, status));
    await order(page);
    await new Promise((resolve) => setTimeout(resolve, 5)); // the new price is asked one timer later
    await page.view.settle();
    assert.deepEqual([storage.length, page.view.canPress(SEND)], [0, newPrice]);
    if (!newPrice) await page.view.press(REVIEW);
    await page.view.press(SEND);
    assert.equal(server.spent, PRICE);
    assert.match(page.view.text(), new RegExp(SAVED.title), 'the song that is being made has its title');
  });
}

for (const [pressed, refusal] of [[SEND, (server) => server.then(refuse('quote_stale', 409))], [REVIEW, (server) => { server.priceFails = failure('contract_stale', 409); }]]) {
  test(`no field of a Custom song can be changed while ${pressed === SEND ? 'its changed price' : 'its changed contract'} is replaced`, async (t) => {
    const server = chatShop();
    const { view } = await open(t, server).then(async (page) => { await switchToCustom(page); return page; });
    if (pressed === SEND) await view.press(REVIEW);
    const reading = held();
    server.readDraft = () => reading.step(() => {});
    refusal(server);
    await view.press(pressed);
    assert.deepEqual(view.fields().filter(({ off }) => !off).map(({ node }) => node.type), []);
    assert.deepEqual([view.canPress('Custom'), view.canPress('Instrumental')], [false, false]);

    server.priceFails = null;
    reading.arrive();
    await new Promise((resolve) => setTimeout(resolve, 5)); // the new price is asked one timer later
    await view.settle();
    await view.press(SEND);
    assert.equal(server.spent, PRICE);
  });
}

test('two presses of Send before the page is drawn again send one request', async (t) => {
  const server = chatShop();
  const { view } = await open(t, server);
  await view.press(REVIEW);
  const { onClick } = [...walk(view.tree)].find(({ node }) => node.props['data-testid'] === 'chat-music-send').node.props;
  onClick({});
  onClick({});
  await view.settle();
  assert.equal(server.sent.length, 1);
});

test('Chat leaves the order that the Create page keeps alone', async (t) => {
  const storage = browserStorage();
  savePendingConfirmation(storage, { quoteId: 'q1', key: 'k1', credits: PRICE, quote: { quote_id: 'q1', total_credits: PRICE }, userId: 'account-1' });
  const { view } = await open(t, chatShop(), { storage });
  assert.deepEqual([view.canPress(REVIEW), view.canPress(SEND)], [true, false]);
  assert.equal(loadPendingConfirmation(storage)?.key, 'k1');
});

test('an order that cannot leave keeps its price, and Chat says why', async (t) => {
  const server = chatShop();
  const storage = browserStorage({ limit: 0 });
  const page = await open(t, server, { storage });
  await order(page);
  assert.equal(server.sent.length, 0);
  assert.match(page.view.text(), /so it was not sent/);

  storage.limit = Infinity;
  server.signedOut = true;
  await page.view.press(SEND);
  assert.match(page.view.text(), SIGN_IN);
  server.signedOut = false;
  await page.view.press(SEND);
  assert.equal(server.spent, PRICE);
  assert.doesNotMatch(page.view.text(), SIGN_IN);
});

test('the price that is still on after starting over buys the same song, not a second one', async (t) => {
  const server = chatShop();
  const page = await open(t, server);
  server.then(replyLost, replyLost);
  await order(page);
  await page.view.press(AGAIN);
  await page.view.press('Start over');
  await page.view.press(SEND);
  assert.equal(server.spent, PRICE);
  await page.view.tick();
  assert.match(page.view.text(), /\[player\]/);
});

test('a person is never stuck behind an order with no clear answer', async (t) => {
  const server = chatShop();
  const page = await open(t, server);
  server.then(neverArrives, neverArrives);
  await order(page);
  await page.view.press(AGAIN);
  await page.view.press('Start over');
  assert.match(page.view.asked(), /you will pay for a second one/);
  await type(page, 'Another song');
  await order(page);
  assert.equal(server.spent, PRICE);
});

test('when a price cannot be had after an order was given up, Chat does not say that nothing was confirmed', async (t) => {
  for (const [code, status, says] of [['network_error', undefined, /network is unavailable/], ['temporarily_unavailable', 502, /Music is temporarily unavailable/]]) {
    const server = chatShop();
    const page = await open(t, server);
    server.then(replyLost, replyLost);
    await order(page);
    await page.view.press(AGAIN);
    await page.view.press('Start over');
    await type(page, 'Another song');
    server.priceFails = failure(code, status);
    await page.view.press(REVIEW);
    assert.equal(server.spent, PRICE);
    assert.match(page.view.text(), says);
    assert.doesNotMatch(page.view.text(), NOT_CHARGED);
  }
});

test('the general Music error is one sentence in every language, so it says nothing about an order', async () => {
  for (const { code } of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/app/${code}/music-suno.mjs`);
    assert.equal(messages['app.music.suno.err.unknown'].match(/[.।。]/gu).length, 1, code);
  }
});

test('a lost order that is accepted shows its song although Chat has no song model left', async (t) => {
  const server = chatShop();
  const storage = browserStorage();
  const first = await open(t, server, { storage });
  server.then(replyLost);
  await order(first);
  first.view.close();

  server.models = () => ({ available: true, balance: 100, concurrency_limit: 4, models: [] });
  const page = await open(t, server, { storage });
  await page.view.press(AGAIN);
  await page.view.tick();
  assert.match(page.view.text(), /\[player\].*Music is temporarily unavailable\.Retry$/);
  assert.deepEqual(page.view.fields(), []);
});

test('no error is shown while the progress of a song cannot be read, and the song still arrives', async (t) => {
  const server = chatShop();
  server.statusFails = true;
  const page = await open(t, server);
  await order(page);
  await page.view.tick();
  assert.match(page.view.text(), /Creating two versions/);
  assert.doesNotMatch(page.view.text(), /network is unavailable/);
  server.statusFails = false;
  await page.view.tick();
  assert.match(page.view.text(), /\[player\]/);
});

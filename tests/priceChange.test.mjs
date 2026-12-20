import test from 'node:test';
import assert from 'node:assert/strict';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
import * as rules from '../app/veyrnox/_lib/priceChange.mjs';
const { NO_PRICE, nextPrice, settlePrice, clearPriceChange, signedAmount } = rules;
const run = (...amounts) => amounts.reduce((state, amount) => nextPrice(state, { amount, kind: 'video' }), NO_PRICE);

test('the first known price is not a change', () => assert.equal(run(9).change, 0));
test('a setting that moves the price shows the signed difference at once', () => {
  assert.equal(run(9, 12).change, 3);
  assert.equal(run(9, 12, 7).change, -2);
  assert.equal(signedAmount(3), '+3'); assert.equal(signedAmount(-2), '−2');
});
test('going back before it settles leaves nothing to say', () => {
  const back = run(9, 12, 9);
  assert.equal(back.change, 0);
  assert.equal(settlePrice(back).said, 0);
});
test('a settled change is said once and the next is measured from it', () => {
  const settled = settlePrice(run(9, 12));
  assert.deepEqual([settled.said, settled.change, settled.base], [3, 3, 12]);
  assert.equal(nextPrice(settled, { amount: 12, kind: 'video' }), settled, 'the same price again is not news');
  assert.equal(nextPrice(settled, { amount: 15, kind: 'video' }).change, 3);
  assert.deepEqual([clearPriceChange(settled).change, clearPriceChange(settled).said], [0, 0]);
});
test('an unknown price or another kind of output clears the comparison', () => {
  assert.equal(nextPrice(run(9, 12), { amount: null, kind: 'video' }), NO_PRICE);
  assert.equal(nextPrice(run(9, 12), { amount: undefined, kind: 'video' }), NO_PRICE);
  assert.equal(nextPrice(nextPrice(run(9, 12), { amount: null }), { amount: 20, kind: 'video' }).change, 0);
  assert.equal(nextPrice(run(9), { amount: 2, kind: 'image' }).change, 0);
});

function button(file = 'PricedGenerateButton.js', name = 'PricedGenerateButton') {
  const pending = new Map(); let id = 0;
  const before = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  const h = hookHarness({ browser: { setTimeout: (fn, ms) => { pending.set(++id, { fn, ms }); return id; }, clearTimeout: key => pending.delete(key) } });
  const priced = h.load('app/veyrnox/_lib/usePriceChange.js', {
    '../../../components/I18nProvider': { useI18n: () => ({ locale: 'en', t: (key, vars) => `${key}(${vars.count ?? `${vars.change}|${vars.price}`})` }) },
    './priceChange.mjs': rules,
  });
  const loaded = h.load(`app/veyrnox/_components/create/${file}`, {
    '@/components/ParticleButton': { ParticleButton: 'button' }, '../../_lib/usePriceChange': priced,
  }, [name]);
  const render = props => nodes(h.render(loaded[name], { label: 'Create', amountKind: 'video', ...props }));
  const fire = ms => { for (const [key, timer] of [...pending]) if (timer.ms === ms) { pending.delete(key); timer.fn(); } };
  return { render, fire, pending, before };
}
const shown = list => list.find(n => n.props?.['data-price-change'])?.props.children;
const said = list => list.find(n => n.props?.role === 'status').props.children;
test('the Create button shows the total and the change, and speaks only after the slider rests', () => {
  const ui = button();
  ui.render({ price: '9 credits', amount: 9 });
  ui.render({ price: '12 credits', amount: 12 });
  const moving = ui.render({ price: '14 credits', amount: 14 });
  assert.equal(shown(moving), 'app.create.priceMore(5)');
  assert.deepEqual([moving.find(n => n.type === 'button').props.children].flat().filter(Boolean), ['Create · 14 credits'], 'the button carries the total alone');
  assert.equal(said(moving), '');
  assert.equal([...ui.pending.values()].filter(x => x.ms === rules.PRICE_SETTLE_MS).length, 1, 'one announcement waits, however many steps');
  ui.fire(rules.PRICE_SETTLE_MS);
  assert.equal(said(ui.render({ price: '14 credits', amount: 14 })), 'app.create.priceChanged(+5|14 credits)');
  ui.render({ price: '14 credits', amount: 14 });
  ui.fire(rules.PRICE_SHOWN_MS);
  const rested = ui.render({ price: '14 credits', amount: 14 });
  assert.equal(shown(rested), undefined); assert.equal(said(rested), '');
});
test('a price that is being checked never shows a stale change', () => {
  const ui = button();
  ui.render({ price: '9 credits', amount: 9 });
  ui.render({ price: '12 credits', amount: 12 });
  const checking = ui.render({ label: 'Checking price…', price: null, amount: null });
  assert.equal(shown(checking), undefined); assert.equal(said(checking), '');
});

test('the shared priced button shows a change only where the caller gives a known amount', () => {
  const ui = button('PricedCreateButton.jsx', 'TrackedCreateButton');
  const props = (count, amount = count) => ({ creditsText: `${count} credits`, amount, amountKind: 'speech' });
  const inner = list => list.find(n => 'note' in (n.props || {})).props.note;
  ui.render(props(4));
  assert.equal(inner(ui.render(props(8))), 'app.create.priceMore(4)');
  ui.fire(rules.PRICE_SETTLE_MS);
  assert.equal(said(ui.render(props(8))), 'app.create.priceChanged(+4|8 credits)');
  assert.equal(inner(ui.render(props(0, null))), '', 'a price being checked clears it');
  const quoted = button('PricedCreateButton.jsx', 'PricedCreateButton');
  assert.equal(shown(quoted.render({ label: 'Approve', creditsText: '12 credits' })), undefined);
  assert.equal(shown(quoted.render({ label: 'Approve', creditsText: '20 credits' })), undefined, 'two reviewed quotes are not compared');
});

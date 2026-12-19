import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
import * as rules from '../app/veyrnox/_lib/liveSlider.mjs';
const { sliderFraction, stepSlider, bigStep } = rules;

const t = (key, vars) => vars ? `${key}(${Object.values(vars).join('|')})` : key;
const mocks = { '../../../components/I18nProvider': { useI18n: () => ({ t }) }, '../_lib/liveSlider.mjs': rules };
const props = over => ({ id: 's', label: 'Speed', value: 1, min: 0.5, max: 2, step: 0.1, formatValue: v => `${v}×`, resetValue: 1, onChange() {}, ...over });
const slider = over => {
  const { LiveSlider } = hookHarness().load('app/veyrnox/_components/LiveSlider.jsx', mocks);
  return nodes(LiveSlider(props(over)));
};
const input = list => list.find(n => n.type === 'input');
const press = (over, key, shiftKey = true, direction = 'ltr') => {
  const sent = []; let prevented = false;
  const before = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ direction });
  try { input(slider({ onChange: v => sent.push(v), ...over })).props.onKeyDown({ key, shiftKey, currentTarget: {}, preventDefault() { prevented = true; } }); }
  finally { globalThis.getComputedStyle = before; }
  return { sent, prevented };
};

test('the value sits along the track and never leaves it', () => {
  assert.equal(sliderFraction({ value: 5, min: 0, max: 10 }), 0.5);
  assert.equal(sliderFraction({ value: 99, min: 0, max: 10 }), 1);
  assert.equal(sliderFraction({ value: -12, min: -12, max: 12 }), 0);
  assert.equal(sliderFraction({ value: 3, min: 3, max: 3 }), 0);
});
test('ten steps stay on the grid and inside the range', () => {
  assert.equal(stepSlider({ value: 1, min: 0.5, max: 2, step: 0.1, steps: 10 }), 2);
  assert.equal(stepSlider({ value: 0.7, min: 0.5, max: 2, step: 0.1, steps: -10 }), 0.5);
  assert.equal(stepSlider({ value: 0.3, min: 0, max: 1, step: 0.01, steps: 10 }), 0.4);
  assert.equal(stepSlider({ value: 10, min: 10, max: 62, step: 5, steps: 50 }), 60);
});
test('only Shift+Arrow is ours; plain arrows, Home and End stay with the browser', () => {
  for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End']) assert.equal(bigStep({ key, shiftKey: false }), 0);
  assert.equal(bigStep({ key: 'Home', shiftKey: true }), 0);
  assert.equal(bigStep({ key: 'ArrowRight', shiftKey: true, rtl: true }), -10);
  assert.equal(bigStep({ key: 'ArrowLeft', shiftKey: true, rtl: true }), 10);
  assert.equal(bigStep({ key: 'ArrowUp', shiftKey: true, rtl: true }), 10);
});
test('Shift+Arrow sends one new value, follows the writing direction and is silent at the end', () => {
  assert.deepEqual(press({ value: 0.5 }, 'ArrowRight'), { sent: [1.5], prevented: true });
  assert.deepEqual(press({ value: 2 }, 'ArrowLeft', true, 'rtl'), { sent: [], prevented: true });
  assert.deepEqual(press({}, 'ArrowRight', false), { sent: [], prevented: false });
});
test('the live value carries its unit, is spoken by the slider alone, and tracks the thumb', () => {
  const list = slider({ value: 2 });
  assert.equal(input(list).props['aria-valuetext'], '2×');
  const output = list.find(n => n.type === 'output');
  assert.equal(output.props.children, '2×');
  assert.equal(output.props['aria-live'], 'off', 'output is a live region by default and would speak every step twice');
  assert.equal(list[0].props.style['--vx-slider-at'], '100%');
});
test('an unavailable slider shows its reason and points to it', () => {
  const list = slider({ disabled: true, disabledReason: 'Choose a look first', note: 'other' });
  assert.equal(input(list).props.disabled, true);
  const reason = list.find(n => n.props?.id === input(list).props['aria-describedby']);
  assert.equal(reason.props.children, 'Choose a look first');
});

function resetHarness(over) {
  const h = hookHarness();
  const { SliderReset } = h.load('app/veyrnox/_components/LiveSlider.jsx', mocks, ['SliderReset']);
  let resets = 0;
  const render = more => nodes(h.render(SliderReset, { label: 'Speed', atStart: false, shown: '1×', onReset: () => { resets += 1; }, ...over, ...more }));
  return { render, count: () => resets };
}
const status = list => list.find(n => n.props?.role === 'status').props.children;
test('Reset returns to the first value, says so once and keeps its focus', () => {
  const h = resetHarness();
  h.render().find(n => n.type === 'button').props.onClick();
  assert.equal(h.count(), 1);
  const done = h.render({ atStart: true });
  const button = done.find(n => n.type === 'button');
  assert.equal(button.props['aria-disabled'], true);
  assert.equal(button.props.disabled, undefined, 'a disabled button would drop keyboard focus');
  assert.equal(status(done), 'app.slider.resetDone(Speed|1×)');
  button.props.onClick();
  assert.equal(h.count(), 1, 'nothing left to reset');
  h.render({ atStart: false });
  assert.equal(status(h.render({ atStart: true })), '', 'walking back by hand is not a reset');
});
test('targets are 48 px and reduced motion stops the thumb', () => {
  const css = readFileSync(new URL('../app/veyrnox/live-slider.css', import.meta.url), 'utf8');
  assert.match(css, /\.vx-live-slider-input \{[^}]*height: 3rem/);
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*transition: none/);
  assert.match(css, /forced-colors: active/);
  assert.match(slider()[0].props.children[0].props.className, /min-h-12/);
});

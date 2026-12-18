import { englishAppImports } from './helpers/appI18nStub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { normaliseNarration, MAX_NARRATION_LENGTH } from '../lib/montageNarration.js';
import { videoAgentBalanceState } from '../app/veyrnox/_lib/authenticatedMedia.js';
const require = createRequire(import.meta.url), SCRIPT = 'This is a private quality assurance test.';
const text = node => Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? text(node.props?.children) : typeof node === 'string' ? node : '';
function find(node, predicate) {
  if (Array.isArray(node)) return node.map(child => find(child, predicate)).find(Boolean);
  if (!node || typeof node !== 'object') return null;
  return predicate(node) ? node : find(node.props?.children, predicate);
}
// Stand-in for the page's PromptBox: a plain function, so the tree walker sees it as a component (with children), not a DOM textarea.
function PromptBox() { return null; }
function harness() {
  const values = [1000, false], refs = [], calls = [];
  let stateIndex = 0, refIndex = 0;
  class GatewayError extends Error {}
  const imports = {
    ...englishAppImports,
    '../../_components/HardPaywallFlag': { usePaidPress: () => (_, send) => send },
    react: { useState(initial) { const at = stateIndex++; if (!(at in values)) values[at] = typeof initial === 'function' ? initial() : initial; return [values[at], value => { values[at] = typeof value === 'function' ? value(values[at]) : value; }]; }, useRef(initial) { const at = refIndex++; return refs[at] ||= { current: initial }; }, useEffect() {}, useCallback: value => value },
    '../../_lib/gateway': { GatewayError, gatewayFetch(path, options) { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); calls.push({ path, body: JSON.parse(options.body), resolve, reject }); return promise; }, notifyBalanceChanged() {} },
    '../../../../lib/montageNarration.js': { normaliseNarration, MAX_NARRATION_LENGTH },
    '../../_lib/useStudioJobs': { useStudioJobs: () => ({ jobs: [], generating: false, startJobs() {} }) },
    '../../_lib/authenticatedMedia': { videoAgentBalanceState },
    '../../_lib/jobHistory': { pushJobHistory() {} }, '../../_components/PromptBox': { PromptBox }, '../../_components/ChipSelect': { ChipSelect: () => null },
  };
  const output = { exports: {} }, source = readFileSync(new URL('../app/veyrnox/app/video-agent/page.js', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'module', 'exports', code)(id => imports[id] || (id === 'react/jsx-runtime' ? require(id) : new Proxy({}, { get: () => () => null })), output, output.exports);
  const render = () => { stateIndex = 0; refIndex = 0; return output.exports.default(); };
  const field = id => find(render(), node => (node.type === 'textarea' || node.type === PromptBox) && node.props.id === id);
  const button = name => find(render(), node => node.props.testId === name) || null;
  render();
  return { render, field, button, calls, fail(code, status) { calls.at(-1).reject(Object.assign(new GatewayError(code), { code, status })); }, edit(id, value) { const target = field(id); assert.ok(target, `field ${id} exists`); target.props.onChange({ target: { value } }); }, respond(at = calls.length - 1) { const call = calls[at]; call.resolve({ plan_id: 'synthetic-ticket', idempotency_key: 'synthetic-key', credits: 165, expires_at: Date.now() / 1000 + 600, narration_text: call.body.narration_text, plan: { summary: 'Synthetic plan', narration_supported: true } }); } };
}
test('exact narration is optional, bounded and visibly included in the approval snapshot', async () => {
  const page = harness();
  assert.equal(page.field('narration-text')?.props.maxLength, 300);
  page.edit('brief', 'Synthetic blue sphere'); page.edit('narration-text', `  ${SCRIPT}  `);
  const pending = page.button('agent-plan').props.onPress();
  assert.equal(page.calls[0].body.narration_text, SCRIPT); page.respond(); await pending;
  assert.ok(text(page.render()).includes(SCRIPT));
  const approve = page.button('agent-approve').props.onPress();
  assert.equal(page.calls[1].body.inputs.narration_text, SCRIPT);
  page.calls[1].resolve({ job_id: 'synthetic-job', balance_after: 835 }); await approve;
});
test('editing narration invalidates the ticket and late plan responses cannot restore an obsolete approval', async () => {
  const page = harness(); page.edit('brief', 'Synthetic blue sphere'); page.edit('narration-text', SCRIPT);
  const first = page.button('agent-plan').props.onPress();
  page.edit('narration-text', 'New exact words.'); page.respond(); await first;
  assert.equal(page.button('agent-approve'), null);
  const second = page.button('agent-plan').props.onPress(); page.respond(); await second;
  const oldApprove = page.button('agent-approve'); assert.ok(oldApprove);
  page.edit('narration-text', 'Changed again.');
  assert.equal(page.button('agent-approve'), null);
  await oldApprove.props.onPress();
  assert.equal(page.calls.filter(call => call.path === '/generations').length, 0);
});
test('control characters block planning, and the native brief default omits narration', async () => {
  const page = harness(); page.edit('brief', 'Synthetic blue sphere'); page.edit('narration-text', 'two\nlines');
  assert.equal(page.button('agent-plan').props.disabled, true);
  page.edit('narration-text', ''); const pending = page.button('agent-plan').props.onPress();
  assert.equal(Object.hasOwn(page.calls[0].body, 'narration_text'), false); page.respond(); await pending;
  assert.ok(page.button('agent-approve'));
});

test('definitively rejected plans return to Re-plan, while uncertain approvals replay the same key', async () => {
  for (const code of ['plan_price_changed', 'plan_expired', 'plan_invalid', 'plan_mismatch', 'plan_key_mismatch']) {
    const page = harness(); page.edit('brief', 'Synthetic blue sphere');
    const planning = page.button('agent-plan').props.onPress(); page.respond(); await planning;
    const approval = page.button('agent-approve').props.onPress(); page.fail(code, 409); await approval;
    assert.equal(page.button('agent-approve'), null, code);
    assert.equal(page.button('agent-plan').props.label, 'Re-plan');
  }
  for (const [code, status] of [['network_error', undefined], ['outcome_unknown', 503], ['rate_limited', 429], ['plan_expired', 503]]) {
    const page = harness(); page.edit('brief', 'Synthetic blue sphere');
    const planning = page.button('agent-plan').props.onPress(); page.respond(); await planning;
    const approval = page.button('agent-approve').props.onPress(); page.fail(code, status); await approval;
    assert.ok(page.button('agent-approve'), code);
    const first = page.calls.at(-1).body;
    const retry = page.button('agent-approve').props.onPress();
    assert.deepEqual(page.calls.at(-1).body, first, code);
    page.calls.at(-1).resolve({ job_id: 'synthetic-job' }); await retry;
  }
});

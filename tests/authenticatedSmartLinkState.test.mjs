import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import ts from 'typescript';
import * as translate from '../lib/i18n/translate.mjs';
import * as locales from '../lib/i18n/locales.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { messagesFor } from '../lib/i18n/catalogs.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
const t = translator('en', { ...messagesFor('en'), ...await appMessagesFor('en') });

const require = createRequire(import.meta.url);
const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const initial = { smartlink: { slug: 'qa-link', title: 'Keep this title', bio: '', theme: 'midnight', published: false }, items: [{ id: 'one', label: 'Keep this link', url: 'https://example.invalid', enabled: true }], totals: { views: 2, clicks: 1 } };
function walk(node, predicate) { if (Array.isArray(node)) return node.flatMap(item => walk(item, predicate)); if (!React.isValidElement(node)) return []; return [...(predicate(node) ? [node] : []), ...walk(node.props.children, predicate)]; }
function text(node) { if (Array.isArray(node)) return node.map(text).join(''); if (React.isValidElement(node)) return text(node.props.children); return node == null ? '' : String(node); }
function editor(options = {}) {
  let cursor = 0; let tree; let revision = 0; let brand = ''; let reads = 0; let writes = 0; const slots = []; const effects = []; const changes = new Set();
  const selection = { getSelectedSocialBrand: () => brand, getSocialBrandRevision: () => revision, getSocialBrandSnapshot: () => ({ brandId: brand, revision }), assertSocialBrandSnapshot: snapshot => { if (snapshot.revision !== revision) throw Object.assign(Error('brand changed'), { code: 'brand_changed', status: 409 }); }, onSocialBrandChange: callback => { changes.add(callback); return () => changes.delete(callback); } };
  const hooks = { ...React, useState(initialValue) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initialValue === 'function' ? initialValue() : initialValue; return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }]; }, useRef(value) { const index = cursor++; return slots[index] ||= { current: value }; }, useEffect(fn, deps) { const index = cursor++; const previous = slots[index]; if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) { previous?.cleanup?.(); slots[index] = { deps }; effects.push(() => { slots[index].cleanup = fn(); }); } }, useSyncExternalStore(_subscribe, snapshot) { return snapshot(); } };
  const client = { getSocialSmartLink: async snapshot => { reads++; return options.read ? options.read(reads, snapshot) : initial; }, getSocialSmartLinkAccounts: async () => ({ brandRole: options.role === undefined ? 'owner' : options.role }), saveSocialSmartLink: async (body, snapshot) => { if(snapshot)selection.assertSocialBrandSnapshot(snapshot); writes++; return options.save?.(body, snapshot); } };
  const stubs = { '../../../../../lib/i18n/translate.mjs': translate, '../../../../../lib/i18n/locales.mjs': locales, '../../../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en' }) }, react: hooks, 'next/link': 'a', '../../../_components/NavBar': { AppNav: () => null }, '../../../_components/Main': { Main: 'main' }, '../../../_components/BrandName': { BrandName: 'span' }, '../../../../lib/authClient': {}, '../../../../lib/socialConnectClient': { listSocialAccounts: client.getSocialSmartLinkAccounts }, '../../../../lib/socialSmartLinkClient': client, '../../../../lib/socialBrandSelection': selection, '../BrandSwitcher': () => null };
  const compiled = ts.transpileModule(`${source('app/veyrnox/app/publish/smartlink/page.js')}\nexport { Editor };`, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const output = { exports: {} }; new Function('require', 'module', 'exports', compiled)(id => stubs[id] || require(id), output, output.exports);
  function render() { cursor = 0; tree = output.exports.Editor(); while (effects.length) effects.shift()(); return tree; }
  render();
  return { async settle() { await new Promise(resolve => setImmediate(resolve)); render(); await new Promise(resolve => setImmediate(resolve)); return render(); }, render, text: () => text(tree), find: predicate => walk(tree, predicate), async save() { const form = walk(tree, node => node.type === 'form')[0]; await form?.props.onSubmit({ preventDefault() {} }); render(); }, retry() { walk(tree, node => node.props['data-testid'] === 'smartlink-retry')[0]?.props.onClick(); render(); }, switchBrand(value) { brand = value; revision++; for (const cb of changes) cb(); render(); }, reads: () => reads, writes: () => writes };
}
test('initial SmartLink load failure never exposes an empty editable form and offers read retry', async () => {
  const ui = editor({ read: async count => { if (count === 1) throw Error('503'); return initial; } }); await ui.settle(); assert.equal(ui.find(node => node.type === 'form').length, 0); assert.match(ui.text(), /Could not load/); assert.equal(ui.find(node => node.props['data-testid'] === 'smartlink-retry').length, 1); ui.retry(); await ui.settle(); assert.match(ui.text(), /Save SmartLink/);
});
for (const role of [null, '', 'unexpected', 'viewer']) test(`SmartLink ${String(role)} role fails closed`, async () => { const ui = editor({ role }); await ui.settle(); assert.equal(ui.find(node => node.props['data-testid'] === 'smartlink-save').length, 0); await ui.save(); assert.equal(ui.writes(), 0); });
test('save/readback failure preserves the loaded form and link collection', async () => { const ui = editor({ read: async count => { if (count > 1) throw Error('503'); return initial; } }); await ui.settle(); await ui.save(); assert.equal(ui.writes(), 1); assert.equal(ui.find(node => node.type === 'input' && node.props.value === 'Keep this title').length, 1); assert.equal(ui.find(node => node.type === 'input' && node.props.value === 'Keep this link').length, 1); assert.match(ui.text(), /Could not save/); });
test('initial asynchronous brand selection invalidates the old response before it becomes editable', async () => { const old = deferred(); const ui = editor({ read: count => count === 1 ? old.promise : Promise.resolve({ ...initial, smartlink: { ...initial.smartlink, title: 'New brand title' } }) }); await Promise.resolve(); ui.switchBrand('new-brand'); old.resolve(initial); await ui.settle(); assert.equal(ui.find(node => node.type === 'input' && node.props.value === 'Keep this title').length, 0); assert.equal(ui.find(node => node.type === 'input' && node.props.value === 'New brand title').length, 1); });
test('a brand switch makes the current form unwritable immediately, even before replacement load', async () => { const pending = deferred(); const ui = editor({ read: count => count === 1 ? Promise.resolve(initial) : pending.promise }); await ui.settle(); ui.switchBrand('new-brand'); await ui.save(); assert.equal(ui.writes(), 0); assert.equal(ui.find(node => node.type === 'form').length, 0); pending.resolve(initial); await ui.settle(); });
test('an explicit plan denial never renders the editable SmartLink form', async () => { const ui = editor({ read: async () => { throw Object.assign(Error('plan'), { status: 402 }); } }); await ui.settle(); assert.match(ui.text(), /SmartLinks are in the Publish Plan/); assert.equal(ui.find(node => node.type === 'form').length, 0); assert.equal(ui.writes(), 0); });
test('a successful empty SmartLink read allows an explicitly authorized owner to create their first page', async () => { const ui = editor({ read: async () => ({ smartlink: null, items: [], totals: { views: 0, clicks: 0 } }) }); await ui.settle(); assert.equal(ui.find(node => node.props['data-testid'] === 'smartlink-save').length, 1); assert.match(ui.text(), /Add your first destination/); });
test('SmartLink client binds role read, document read and write to the same explicit snapshot', async () => {
  const calls = []; globalThis.__smartLinkRequests = (...args) => { calls.push(args); };
  const code = source('app/lib/socialSmartLinkClient.js').replace(/import\s*\{\s*gatewayFetch\s*\}\s*from\s*['"][^'"]+['"];?/, 'const gatewayFetch=globalThis.__smartLinkRequests;');
  const client = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`); const snapshot = Object.freeze({ brandId: 'synthetic-brand', accountId: 'synthetic-account', revision: 1 });
  client.getSocialSmartLink(snapshot); client.getSocialSmartLinkAccounts(snapshot); client.saveSocialSmartLink({ title: 'Synthetic' }, snapshot);
  assert.deepEqual(calls.map(call => call[0]), ['/social/smartlink', '/social/accounts', '/social/smartlink']); for (const call of calls) assert.equal(call[3], snapshot);
});
test('gateway checks explicit brand snapshot again after token refresh, without sending a wrong-brand PUT', async () => {
  let revision = 0; let sent = 0; const token = deferred(); const auth = { getFreshAccessToken: () => token.promise, getSession: () => ({ access_token: 'synthetic', user: { id: 'fixture' } }), clearSession() {} };
  const selection = { getSelectedSocialBrand: () => 'new-brand', setSelectedSocialBrand() {}, assertSocialBrandSnapshot: snapshot => { if (snapshot.revision !== revision) throw Object.assign(Error('changed'), { code: 'brand_changed' }); } };
  globalThis.__smartLinkGateway = { auth, selection };
  const code = source('app/veyrnox/_lib/gateway.js').replace(/import\s*\{[^}]+\}\s*from\s*['"][^'"]+['"];?/g, statement => statement.includes('musicWatch') ? 'const noteMusicRequest=()=>{};' : statement.includes('authClient') ? 'const {getFreshAccessToken,getSession,clearSession}=globalThis.__smartLinkGateway.auth;' : statement.includes('socialBrandSelection') ? 'const {getSelectedSocialBrand,setSelectedSocialBrand,assertSocialBrandSnapshot}=globalThis.__smartLinkGateway.selection;' : statement.includes('analyticsClient') ? 'const captureOperationalError=()=>{};' : statement.includes('analyticsPrivacy') ? 'const normaliseGatewayPath=value=>value;' : statement.includes('mfaStepUpWait') ? 'const waitForStepUp=async()=>{};' : 'const apiErrorDetails=()=>({});');
  const gateway = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  globalThis.fetch = async () => { sent++; return Response.json({ ok: true }); };
  const request = gateway.gatewayFetch('/social/smartlink', { method: 'PUT', body: '{}' }, false, { brandId: 'old-brand', revision }); revision++; token.resolve('synthetic'); await assert.rejects(request, { code: 'brand_changed' }); assert.equal(sent, 0);
});

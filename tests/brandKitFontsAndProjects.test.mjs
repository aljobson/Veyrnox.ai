import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { hideBrandProject, readHiddenBrandProjects } from '../app/veyrnox/_lib/brandHiddenProjects.js';

const FONTS = ['sans-serif', 'serif', 'monospace', 'Arial', 'Helvetica', 'Verdana', 'Georgia', 'Times New Roman', 'Courier New', 'Impact'];
const PICKER = 'app/veyrnox/_components/editor/BrandFontPicker.js', CHIPS = 'app/veyrnox/_components/editor/BrandProjectChips.js';
const FILES = 'app/veyrnox/_components/editor/BrandAssetPicker.js';
const projects = [{ id: 'p1', name: 'Summer launch' }, { id: 'p2', name: 'Winter launch' }];

function memory(initial = {}) {
  const rows = new Map(Object.entries(initial));
  return { getItem: key => rows.get(key) ?? null, setItem: (key, value) => { rows.set(key, value); }, rows };
}

test('the fonts drop-down shows the font in use, and lists the same ten fonts as the phone app', async () => {
  const messages = await appMessagesFor('en');
  const draw = (open, fonts) => {
    const f = fixture('en', '/app/brand-kit', { messages, states: { [PICKER]: [open] } });
    return f.render(React.createElement(f.load(PICKER).BrandFontPicker, { fonts, onChange() {} }));
  };
  const closed = draw(false, ['Georgia']);
  assert.match(closed, /aria-expanded="false"[^>]*>.*Georgia/);
  assert.doesNotMatch(closed, /type="checkbox"/);
  const open = draw(true, ['Georgia']);
  assert.deepEqual([...open.matchAll(/<input[^>]*type="checkbox"[^>]*\/?>([^<]+)<\/label>/g)].map(match => match[1]), FONTS);
  assert.equal(open.match(/checked=""/g).length, 1);
  assert.match(draw(false, []), /aria-expanded="false"[^>]*>.*sans-serif/, 'a kit with no fonts shows the first one');
});

test('removing a project asks first, says only the list changes: cancel changes nothing, confirm takes off that project only', async () => {
  const messages = await appMessagesFor('en');
  const draw = asking => {
    let dialog = null; const hidden = [];
    const f = fixture('en', '/app/brand-kit', { messages, states: { [CHIPS]: [asking] }, moduleMocks: { '../ConfirmDialog': { ConfirmDialog: props => { dialog = props; return null; } } } });
    const html = f.render(React.createElement(f.load(CHIPS).BrandProjectChips, { projects, selected: '', onSelect() {}, onHide: project => hidden.push(project.id) }));
    return { html, dialog, hidden };
  };
  const idle = draw(null);
  assert.equal(idle.dialog, null, 'nothing is asked before a press');
  for (const { name } of projects) assert.match(idle.html, new RegExp(name));
  const asked = draw(projects[0]);
  assert.equal(asked.dialog.title, 'Remove this project from the Brand kit?');
  assert.equal(asked.dialog.body, 'Only this list changes. The project and its files stay in your Library.');
  assert.equal(asked.dialog.confirmLabel, 'Remove');
  assert.match(idle.html, /aria-label="Remove Summer launch from this list"/);
  assert.doesNotMatch(idle.html + asked.dialog.title + asked.dialog.body + asked.dialog.confirmLabel, /[Dd]elete|undone/);
  asked.dialog.onCancel();
  assert.deepEqual(asked.hidden, []);
  asked.dialog.onConfirm();
  assert.deepEqual(asked.hidden, ['p1']);
});

test('removing a saved item asks first, and takes off that item only', async () => {
  const assets = ['one', 'two'].map(assetId => ({ projectId: 'p1', assetId, name: assetId, credit: '', usage: '', url: '' }));
  let dialog = null; const changes = [];
  const f = fixture('en', '/app/brand-kit', { messages: await appMessagesFor('en'), states: { [FILES]: [null, false, '', {}, assets[0], ''] }, moduleMocks: { '../ConfirmDialog': { ConfirmDialog: props => { dialog = props; return null; } } } });
  f.render(React.createElement(f.load(FILES).BrandAssetPicker, { workspaceId: 'workspace', assets, onChange: next => changes.push(next) }));
  assert.equal(dialog.title, 'Remove one?');
  dialog.onCancel();
  assert.deepEqual(changes, []);
  dialog.onConfirm();
  assert.deepEqual(changes, [[assets[1]]]);
});

test('a removed project stays off the list for that account and workspace only', () => {
  const storage = memory();
  assert.deepEqual(hideBrandProject('owner', 'work', 'p1', [], storage), ['p1']);
  assert.deepEqual(readHiddenBrandProjects('owner', 'work', storage), ['p1']);
  assert.deepEqual(hideBrandProject('owner', 'work', 'p1', ['p1'], storage), ['p1'], 'never listed twice');
  assert.deepEqual(readHiddenBrandProjects('other', 'work', storage), []);
  assert.deepEqual(readHiddenBrandProjects('owner', 'home', storage), []);
});

test('a browser that cannot store the list still takes the project off, and a damaged list hides nothing', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.deepEqual(readHiddenBrandProjects('owner', 'work', blocked), []);
  assert.deepEqual(hideBrandProject('owner', 'work', 'p1', [], blocked), ['p1']);
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    assert.deepEqual(readHiddenBrandProjects('owner', 'work'), [], 'a browser that blocks storage still lists every project');
    assert.deepEqual(hideBrandProject('owner', 'work', 'p1', []), ['p1']);
  } finally {
    if (real) Object.defineProperty(globalThis, 'localStorage', real); else delete globalThis.localStorage;
  }
  for (const value of ['{', '{"p1":true}', 'null']) assert.deepEqual(readHiddenBrandProjects('owner', 'work', memory({ 'veyrnox_brand_hidden_projects:owner:work': value })), []);
});

test('every language has the questions', async () => {
  const english = await appMessagesFor('en');
  for (const { code: locale } of LOCALES) {
    const messages = await appMessagesFor(locale);
    for (const key of ['projects', 'deleteProject.title', 'deleteProject.body', 'removeProject', 'latestProject', 'removeAsset.title', 'removeAsset.body', 'removeAsset.confirm']) {
      const value = messages[`app.editor.brandAssets.${key}`];
      assert.ok(value, `${locale} ${key}`);
      if (locale !== 'en' && !(locale === 'fr' && key === 'projects')) assert.notEqual(value, english[`app.editor.brandAssets.${key}`], `${locale} ${key}`);
    }
    assert.match(messages['app.editor.brandAssets.removeAsset.title'], /\{name\}/, locale);
    assert.match(messages['app.editor.brandAssets.removeProject'], /\{name\}/, locale);
  }
});

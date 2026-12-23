import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { canvasV2Enabled } from '../app/veyrnox/_lib/canvasV2Switch.js';
import en from '../lib/i18n/messages/app/en/canvas-v2.mjs';
import { CANVAS_V2_GENERATION_TYPES, CANVAS_V2_NODE_TYPES } from '../app/veyrnox/_lib/canvasV2Graph.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DIR = 'app/veyrnox/_components/canvasV2';
const sources = Object.fromEntries(readdirSync(new URL(`../${DIR}`, import.meta.url)).map(file => [file, read(`${DIR}/${file}`)]));
const all = Object.values(sources).join('\n');

test('Canvas V2 ships off: only CANVAS_V2_ENABLED=true turns it on, and the page keeps today\'s Canvas otherwise', () => {
  assert.equal(canvasV2Enabled({}), false);
  assert.equal(canvasV2Enabled({ CANVAS_V2_ENABLED: 'TRUE' }), false);
  assert.equal(canvasV2Enabled({ CANVAS_V2_ENABLED: '1' }), false);
  assert.equal(canvasV2Enabled({ CANVAS_V2_ENABLED: 'true' }), true);
  assert.equal(canvasV2Enabled({ APP_RUNTIME_FLAGS: '{"canvasV2":true}' }), true);
  assert.equal(canvasV2Enabled({ APP_RUNTIME_FLAGS: '{"canvasV2":"true"}' }), false);
  const page = read('app/veyrnox/app/canvas/page.js');
  assert.match(page, /if \(canvasV2Enabled\(\)\) return [^\n]*<CanvasV2Workspace requestedStarter=\{requestedStarter\}/);
  assert.match(page, /\n  return <div className="min-h-dvh bg-vx-base text-vx-fg"><AppNav active="canvas"\/><Main><CanvasWorkspace requestedStarter=\{requestedStarter\}\/><\/Main><\/div>;/);
  assert.doesNotMatch(read('app/veyrnox/_components/canvas/CanvasWorkspace.js'), /canvasV2/i, 'the V1 workspace is untouched');
});

test('user-facing Canvas V2 text says Create, never Make', () => {
  for (const [key, value] of Object.entries(en)) assert.doesNotMatch(value, /\bmak(e|es|ing)\b/i, key);
  assert.doesNotMatch(all, />\s*Make\b/);
  assert.equal(en['app.canvasV2.create'], 'Create · {credits} credits');
});

test('every key the V2 workspace uses exists in English, including per-type labels', () => {
  const used = [...all.matchAll(/app\.canvasV2\.([A-Za-z.]+)(\$\{)?/g)].filter(match => !match[2]).map(match => `app.canvasV2.${match[1].replace(/\.$/, '')}`);
  assert.ok(used.length > 40);
  for (const key of new Set(used)) assert.ok(en[key], key);
  for (const type of CANVAS_V2_NODE_TYPES) assert.ok(en[`app.canvasV2.node.${type}`], type);
  for (const type of CANVAS_V2_GENERATION_TYPES) assert.ok(en[`app.canvasV2.empty.${type}`], type);
});

test('nothing spends on load: one generation request, sent only from the Create handler', () => {
  assert.doesNotMatch(all, /['"`]\/generations['"`]/, 'components never post directly');
  const workspace = sources['CanvasV2Workspace.js'];
  assert.equal(workspace.match(/submitCanvasV2Run\(/g).length, 1);
  assert.match(workspace, /const create = async \(node, choice\) => \{\n[^\n]*\n    if \(!choice \|\| inFlight\.current\.has\(flight\)\) return;/, 'a double tap is ignored');
  assert.match(sources['CanvasV2Composer.js'], /onClick=\{\(\) => onCreate\(chosen\)\}/);
  assert.doesNotMatch(sources['useCanvasV2Jobs.js'], /method: 'POST'|submitCanvasV2Run/, 'polling only reads');
  assert.match(read('app/veyrnox/_lib/canvasV2Run.js'), /confirmed_credits: price, max_charge_credits: price/);
});

test('every card, starter and input chip draws a real preview, never a bare icon or file name', () => {
  assert.match(sources['CanvasV2Node.js'], /node\.media \? <CanvasV2Media media=\{node\.media\} title=\{title\} active=\{selected\} \/> : <TextPreview node=\{node\} \/>/);
  assert.match(sources['CanvasV2Starters.js'], /<GraphPreview workspace=\{starter\.workspace\} \/>/);
  assert.match(sources['CanvasV2Composer.js'], /function InputChip[\s\S]*<CanvasV2Thumb node=\{node\} \/>/);
  assert.match(sources['CanvasV2Media.js'], /function CanvasV2Thumb[\s\S]*<img src=\{picture\}[\s\S]*<video src=\{source\.url\}[\s\S]*node\.body\.slice\(0, 80\)/);
  assert.doesNotMatch(all, /staticSrc\.split|\.split\('\/'\)\.pop\(\)/, 'no file names as labels');
  assert.match(sources['CanvasV2Media.js'], /onError=\{source\.invalidate\}/, 'an expired signed URL becomes an explicit retry state');
  assert.match(sources['CanvasV2ActionBar.js'], /allowedStaticSrc\(node\.media\?\.staticSrc, CANVAS_V2_EXAMPLE_ASSETS\)/, 'downloads re-check the example allow-list at render time');
});

test('the composer defaults to the fastest model and always shows the price', () => {
  const composer = sources['CanvasV2Composer.js'];
  assert.match(composer, /canvasV2Choices\(models, node, references\)/);
  assert.match(composer, /t\('app\.canvasV2\.create', \{ credits: chosen\.price \}\)/);
  assert.match(composer, /t\('app\.canvasV2\.switchCheaper', \{ model: cheaper\.model\.name, credits: cheaper\.price \}\)/);
  assert.match(composer, /disabled=\{busy \|\| Boolean\(blocked\) \|\| !chosen\}/);
  assert.match(composer, /!live \? t\('app\.canvasV2\.catalogStale'\)/, 'a stale catalogue turns Create off');
});

test('the board opens fitted, and its composer and app bar take their places from the shared layout rules', () => {
  const workspace = sources['CanvasV2Workspace.js'];
  assert.match(workspace, /useState\(\{ width: 0, height: 0 \}\)/, 'the first fit waits for the measured board');
  assert.match(workspace, /canvasV2ComposerPlace\(onScreen, size, grown\)/);
  assert.match(workspace, /label: titles\.board \}/);
  assert.doesNotMatch(workspace, /titles\.title\b/);
  assert.match(read('app/veyrnox/app/canvas/page.js'), /<div className="vx-dark-scope [^"]*"><AppNav active="canvas" immersive\/>/);
});

test('the side panel writes a card and never sends or prices anything', () => {
  assert.doesNotMatch(sources['CanvasV2Panel.js'], /submitCanvasV2Run|gatewayFetch|fetch\(|onCreate/);
  assert.match(sources['CanvasV2Panel.js'], /onDescribe\(type, text\.trim\(\)\)/);
  assert.doesNotMatch(sources['CanvasV2Assets.js'], /method:/, 'the files drawer only reads');
});

test('card 04 title, plan and length agree with the 8 s model in every language', async () => {
  const locales = ['en', 'es', 'zh', 'hi', 'ar', 'fr', 'pt', 'de', 'ja', 'ko', 'ru'];
  for (const locale of locales) {
    const { default: messages } = await import(`../lib/i18n/messages/app/${locale}/canvas-v2.mjs`);
    const title = messages['app.canvasV2.example.film'];
    assert.doesNotMatch(title, /30/, `${locale} film title drops 30 s`);
    assert.match(title, /8/, `${locale} film title says 8 s`);
  }
  assert.match(sources['CanvasV2Composer.js'], /canvasV2ClipSeconds\(model, node\.settings\)/, 'the length note uses the real clip length');
});

test('an account switch closes open files and saves a late reply to the account that sent it', () => {
  const workspace = sources['CanvasV2Workspace.js'];
  assert.match(workspace, /ownerRef\.current = account;\n\s+setOwner\(account\);\n\s+setFiles\(null\)/);
  assert.match(workspace, /const commit = useCallback\(change => \{\n    if \(ownerRef\.current !== owner\) return;/);
  assert.match(workspace, /if \(ownerRef\.current !== owner\) \{ patchSaved\(owner, node\.id, patch\); return; \}/);
});

import { withoutPromptCount } from './helpers/promptCount.mjs';
import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import { previousLabelStyle, previousTemplateSurfaceLayout } from './helpers/templateSurfaceLayout.mjs';
import { presetStep } from '../lib/i18n/presetSteps.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { duplicateKeeperId } from '../app/veyrnox/_lib/duplicateTemplateIds.js';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as React from 'react';
import ts from 'typescript';
import { fixture } from './helpers/publicSiteRender.mjs';
import { PRESETS } from '../app/veyrnox/_lib/templates.js';
import { templateContract } from '../lib/templateContract.js';
import { templateModelId, MODELS } from '../app/veyrnox/_lib/tokens.js';
import { templateSourceAspect } from '../lib/templateFraming.js';
import { templateDetail } from '../lib/clientTemplates.js';
import { writeStudioDraft, takeStudioDraft } from '../app/veyrnox/_lib/landingDraft.js';
import { internalModelId, publicModelId } from '../lib/publicModelIds.js';
import { templateArrival } from '../app/veyrnox/_lib/templateDraft.js';
const page = 'app/veyrnox/presets/[id]/page.js';
const recipe = 'app/veyrnox/_components/TemplateRecipe.js';
const framing = 'lib/templateFraming.js';
// Snapshots of the base-commit (aba3757e9) sources, so the comparison needs no git history (CI clones shallow).
const base = path => readFileSync(new URL(`./fixtures/template-base-sources/${path.replaceAll('/', '_')}.txt`, import.meta.url), 'utf8');

test('repository source routing uses the shared route; only catalog readers may resolve legacy labels', () => {
  const allow = new Map([
    ['app/veyrnox/_lib/tokens.js', 'central route fallback and legacy price comparison'],
    ['scripts/audit-template-fidelity.mjs', 'audit determines the original catalog model before binding'],
  ]);
  const displayReaders = new Set([
    'lib/clientTemplates.js', 'app/veyrnox/presets/[id]/page.js',
    'app/veyrnox/_components/TemplateArtwork.js', 'app/veyrnox/_components/film/FilmWorkspace.js',
    'app/veyrnox/_components/PresetGallery.js', 'app/veyrnox/_sections/showcase.js',
    'app/veyrnox/_components/PresetCard.js', 'app/veyrnox/_lib/filmTemplateDraft.js',
    'app/veyrnox/_lib/templates.js', 'app/veyrnox/_lib/templateCardOffer.js',
  ]); // Catalog metadata, display labels, search facets and descriptive Film drafts only.
  // git, not ripgrep: the test must not depend on a tool that is missing from CI or a developer shell.
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', '*.js', '*.jsx', '*.mjs', '*.ts', '*.tsx'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim().split('\n').filter(f => f && existsSync(f) && !f.startsWith('node_modules/') && !f.includes('/node_modules/'));
  const offenders = [];
  for (const file of files) {
    if (/(^|\/)(tests|__tests__|fixtures)\/|\.(test|spec)\./.test(file) || allow.has(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (!text.includes('modelIdForName') && !/(?:preset|template)\??\.model\b/.test(text)) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = node => {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'model' && /^(preset|template)$/.test(node.expression.getText(source)) && !displayReaders.has(file)) offenders.push(file);
      if (ts.isCallExpression(node) && /modelIdForName$/.test(node.expression.getText(source)) && node.arguments.some(arg => /(?:\?\.|\.)model\b|\[['"]model['"]\]/.test(arg.getText(source)))) offenders.push(file);
      ts.forEachChild(node, visit);
    }; visit(source);
  }
  assert.deepEqual([...new Set(offenders)], []);
  for (const path of allow.keys()) assert.match(readFileSync(path, 'utf8'), /modelIdForName/);
});

test('Create arrival restores an edited bound-model draft without a model URL parameter', () => {
  const preset = PRESETS.find(p => templateContract(p.id)?.class === 'bound' && templateContract(p.id).modelId === 'kling-3.0-i2v' && p.model === 'Kling 3.0 · I2V');
  const source = readCreateSource();
  const requestedExpression = source.match(/const requested = (.*);/)[1];
  const params = new URLSearchParams({ preset: preset.id });
  const requested = new Function('params', 'preset', 'templateModelId', 'internalModelId', 'replay', `return ${requestedExpression}`)(params, preset, templateModelId, internalModelId, null);
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const prompt = 'Edited draft: keep these exact words.  ';
  assert.equal(writeStudioDraft(storage, { prompt, model: 'kling-3.0-i2v', templateId: preset.id }), true);
  const draft = takeStudioDraft(storage, requested, Date.now(), preset.id);
  const arrival = templateArrival(preset, MODELS, params, draft);
  assert.equal(requested, 'kling-3.0-i2v');
  assert.equal(arrival.modelId, requested);
  assert.equal(arrival.draft.prompt, prompt);
});

test('detail runnable verdict and /api/templates detail agree for every bound template', async () => {
  const f = fixture('en', '/presets/window-explode', { moduleMocks: { '../../_components/TemplateRecipe': { TemplateRecipe: () => null } } });
  const Page = f.load(page).default;
  for (const preset of PRESETS.filter(p => !duplicateKeeperId(p.id) && templateContract(p.id)?.class === 'bound')) {
    const tree = await Page({ params: Promise.resolve({ id: preset.id }) });
    let actual;
    const visit = node => { if (!React.isValidElement(node)) return; if (node.props.preset?.id === preset.id && 'sourcePromptRunnable' in node.props.preset) actual = node.props.preset; React.Children.forEach(node.props.children, visit); };
    visit(tree);
    assert.equal(actual.sourcePromptRunnable, templateDetail(preset.id).sourcePromptRunnable, preset.id);
  }
});

// Apply reviewed class changes only to the old fixture. All other page markup,
// including links, labels and crop guidance, still compares byte for byte.
function compactPage(html) {
  return html
    .replace('max-w-[1300px] mx-auto px-4 sm:px-6 pt-10 sm:pt-16 pb-28', 'max-w-[1300px] mx-auto px-4 sm:px-6 pt-4 sm:pt-7 pb-20')
    .replace('<div class="max-w-[1052px]">', '<div class="mx-auto max-w-[1052px]">')
    .replace('mt-6 grid gap-x-10 gap-y-6 lg:grid-cols-[1fr_420px] lg:grid-rows-[auto_1fr] lg:gap-y-0', 'mt-3 grid gap-x-7 gap-y-4 md:grid-cols-[minmax(0,1fr)_minmax(360px,1fr)] md:grid-rows-[auto_1fr]')
    .replace('lg:col-start-2 lg:row-start-1', 'min-w-0 md:col-start-2 md:row-start-1')
    .replace('mt-2 vx-display vx-title-detail', 'vx-display mt-1 text-balance text-2xl wrap-anywhere sm:text-4xl')
    .replace('lg:col-start-1 lg:row-start-1 lg:row-span-2', 'min-w-0 md:col-start-1 md:row-start-1 md:row-span-2')
    .replace('relative mx-auto max-w-[480px]', 'relative mx-auto max-w-[480px] [&amp;_video]:object-contain [&amp;_div:has(&gt;video)]:max-h-[32svh] md:[&amp;_div:has(&gt;video)]:max-h-[70svh]')
    .replace('lg:col-start-2 lg:row-start-2', 'min-w-0 md:col-start-2 md:row-start-2');
}

// Reorder the frozen controls, keeping their exact prompts, privacy notice,
// upload inputs, selected options, disabled states, prices, links and steps.
function compactRecipe(html) {
  const start = '<h2 class="mt-8 font-vx-mono text-[11px] tracking-[0.12em] text-vx-fg-muted">Exact community prompt</h2>';
  const end = '<p class="mt-3 text-[13px] text-vx-fg-muted">Nothing is charged until you press Generate. Failed generations refund in full.</p></div>';
  const [before, recipe] = html.split(start);
  const [body, after] = recipe.split(end);
  const [editor, controls] = body.split('<div class="mt-8"><dl class="grid grid-cols-2 gap-3 text-[14px]">');
  const notice = editor.match(/<p role="note" data-source-prompt-duplicate-of="[^"]+"[^>]*>[^<]+<\/p>/)?.[0] ?? '';
  const [fields, actions] = controls.split('</dl>');
  const [cost, price] = fields.match(/^<div><dt class="text-vx-fg-muted">Cost<\/dt><dd class="font-vx-mono vx-num text-\[22px\] font-bold text-vx-money">(\d+ cr)<\/dd><\/div>/);
  const selectors = fields.slice(cost.length);
  const ratio = selectors.match(/<option value="(\d+:\d+)" selected="">/)?.[1];
  const duration = selectors.match(/<option value="\d+" selected="">(\d+ seconds) · /)[1];
  const settings = selectors.replace('<div><dt class="text-vx-fg-muted">Aspect ratio', '<div class="col-span-2 min-w-0"><dt class="text-vx-fg-muted">Aspect ratio')
    .replace('aria-label="Aspect ratio" class="mt-1 min-h-11 max-w-full', 'aria-label="Aspect ratio" class="mt-1 min-h-11 w-full');
  const chatStart = '<div class="mt-3 rounded-xl border border-vx-border bg-vx-panel/40 p-4"><p class="font-bold">Want help shaping this template?</p>';
  const [buttons, chatBody] = actions.split(chatStart);
  const chat = '<div class="mt-4 border-t border-vx-border pt-4"><p class="text-sm font-semibold">Want help shaping this template?</p>' +
    chatBody.replace('vx-press mt-3 inline-flex aria-disabled:opacity-50 rounded-full border border-vx-accent px-5 py-2 text-sm font-extrabold text-vx-accent', 'vx-press inline-flex min-h-11 items-center text-sm font-semibold text-vx-accent aria-disabled:opacity-50');
  const at = buttons.lastIndexOf('<button ');
  const primary = buttons.slice(0, at)
    .replace('<fieldset class="mt-5 rounded-xl border border-vx-border bg-vx-panel/40 p-4"><legend class="px-1 text-sm font-bold">', '<fieldset class="min-w-0"><legend class="text-sm font-semibold">')
    .replace(/<p class="mt-1 text-\[13px\] leading-5 text-vx-fg-muted">([^<]+)<\/p>(.*)<\/fieldset>/s, '$2<p class="mt-2 text-xs leading-5 text-vx-fg-muted">$1</p></fieldset>')
    .replace('mt-3 flex min-h-14 items-center gap-3', 'mt-2 flex min-h-14 flex-wrap items-center gap-2')
    .replace('min-w-0 flex-1 truncate text-xs', 'min-w-16 flex-1 truncate text-xs')
    .replace('>Choose a photo for this template<input', '>Choose photo<input');
  const studio = buttons.slice(at)
    .replace('vx-press mt-6 ms-3 inline-flex items-center gap-4 rounded-full border border-vx-accent px-6 py-3.5 font-extrabold', 'vx-press mt-3 inline-flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold')
    .replace('vx-press mt-6 inline-flex items-center gap-4 rounded-full', 'vx-press mt-4 inline-flex w-full items-center justify-between gap-4 rounded-full')
    .replace('>Use this template<', '>Continue to Create<')
    .replace('>' + price + '</span>', '><span class="sr-only">Cost </span>' + price + '</span>');
  const summary = '<summary class="cursor-pointer py-3 text-sm font-semibold text-vx-fg-muted hover:text-vx-fg">';
  return before + notice + '<div class="mt-4 min-w-0">' + (primary || studio) +
    end.replace('mt-3 text-[13px]', 'mt-2 text-xs leading-5').replace('</div>', '') +
    '<details class="mt-3 border-t border-vx-border">' + summary + 'Details<span class="ms-2 font-normal">' +
    [ratio, duration].filter(Boolean).join(' · ') + '</span></summary><dl class="grid grid-cols-2 gap-3 text-sm">' +
    settings + '</dl>' + (primary ? studio : '') + chat + '</details></div>' +
    '<details class="border-t border-vx-border">' + summary + 'Exact community prompt</summary>' +
    editor.replace(notice, '').replace('rows="12"', 'rows="8"') + '</details>' + after;
}

// Compare the static recipe/detail against base with the same interactive controls
// on both sides: picker availability and hints have their own F3/F5 render tests.
const controls = { '../_components/UseTemplate': { UseTemplate: () => null }, './UseTemplate': { UseTemplate: () => null } };
test('non-bound recipe/detail markup changes only planned duration guidance and layout', async () => {
  const old = fixture('en', '/presets', { sourceOverrides: { [page]: base(page), [recipe]: base(recipe), [framing]: base(framing), 'app/veyrnox/_components/UseTemplate.js': base('app/veyrnox/_components/UseTemplate.js') } });
  // The prompt box is deliberately hidden by default; everything else on the page must stay byte-identical.
  const now = fixture('en', '/presets', { moduleMocks: { '../_lib/templatePromptDisplay': { useTemplatePromptDisplay: () => ({ hidden: false, revealed: false, unedited: false, reveal() {} }) } } });
  const t = translator('en');
  const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;');
  function compare(after, before, preset, surface) {
    const select = after.match(/<select aria-label="Direct clip length"[^>]*>(.*?)<\/select>/)?.[1] || '';
    const durations = [...select.matchAll(/<option value="(\d+)"/g)].map(match => Number(match[1]));
    let expected = before;
    for (const step of preset.steps || []) {
      expected = expected.replace(`<li>${escapeText(presetStep(t, step))}</li>`, `<li>${escapeText(presetStep(t, step, durations))}</li>`);
    }
    assert.equal(previousTemplateSurfaceLayout(withoutPromptCount(after)), compactRecipe(compactPage(expected)), `${preset.id}: ${surface}`);
  }
  const checked = [];
  for (const preset of PRESETS.filter(p => !duplicateKeeperId(p.id) && !['bound', 'blocked-needs-video'].includes(templateContract(p.id)?.class))) {
    compare(now.render(React.createElement(now.load(recipe).TemplateRecipe, { preset })), old.render(React.createElement(old.load(recipe).TemplateRecipe, { preset })), preset, 'recipe');
    const params = Promise.resolve({ id: preset.id });
    compare(now.render(await now.load(page).default({ params })), old.render(await old.load(page).default({ params })), preset, 'detail');
    checked.push(preset.id);
  }
  assert.ok(checked.filter(id => templateContract(id)?.class === 'like-for-like-safe').length >= 3);
  mkdirSync('.gstack/a2-round3', { recursive: true });
  writeFileSync('.gstack/a2-round3/nonbound-markup-ids.json', JSON.stringify(checked, null, 2) + '\n');
});
const normalize = html => html.replace(/<a href="\/models\/[^\"]+" class="font-bold underline underline-offset-4">[^<]+<\/a>/g, '<model-link/>');
test('bound detail differs only in model link/name and reviewed crop guidance; lists every changed id', async () => {
  const old = fixture('en', '/presets', { moduleMocks: controls, sourceOverrides: { [page]: base(page), [framing]: base(framing) } });
  const now = fixture('en', '/presets', { moduleMocks: controls });
  const changed = [], cropChanges = [];
  for (const preset of PRESETS.filter(p => !duplicateKeeperId(p.id) && templateContract(p.id)?.class === 'bound')) {
    const params = Promise.resolve({ id: preset.id });
    // Labels moved to the sentence-case style; both sides compare in the older one.
    const before = compactPage(previousLabelStyle(old.render(await old.load(page).default({ params }))));
    const after = withoutPromptCount(now.render(await now.load(page).default({ params })));
    if (before !== previousLabelStyle(after)) changed.push(preset.id);
    let expected = normalize(before);
    if (!preset.sourceAspect && old.load(framing).templateSourceAspect(preset) && !templateSourceAspect(preset)) {
      cropChanges.push(preset.id);
      expected = expected.replace(/<div class="mt-4 rounded-xl border border-vx-border px-4 py-3 text-\[14px\] text-vx-fg-body"><p>(.*?)<\/p><p class="mt-2 font-bold">[^<]+<\/p><\/div>/s, '<p class="mt-4 rounded-xl border border-vx-border px-4 py-3 text-[14px] text-vx-fg-body">$1</p>');
    }
    assert.equal(previousLabelStyle(normalize(after)), expected, preset.id);
    // ADR-0309 amendment 3: long one-photo recipes run on the kie Seedance offer; the link names the contract's model.
    const bound = MODELS.find(m => m.id === templateContract(preset.id).modelId);
    assert.ok(after.includes(`href="/models/${publicModelId(bound.id)}" class="font-bold underline underline-offset-4">${bound.name}</a>`), preset.id);
  }
  // ADR-0309 amendment 3: only recipes moved to the kie Seedance offer (it takes its own aspect) lose the crop-to-shape hint.
  assert.ok(cropChanges.length > 0 && cropChanges.every(id => templateContract(id).modelId === 'seedance-2.0-photo-kie'), cropChanges.join(','));
  assert.deepEqual(changed, PRESETS.filter(p => !duplicateKeeperId(p.id) && templateContract(p.id)?.class === 'bound' && (p.model !== 'Kling 3.0 · I2V' || templateContract(p.id).modelId !== 'kling-3.0-i2v')).map(p => p.id));
  mkdirSync('.gstack/a2-round3', { recursive: true });
  writeFileSync('.gstack/a2-round3/bound-markup-changes.json', JSON.stringify({ changed, cropChanges }, null, 2) + '\n');
});

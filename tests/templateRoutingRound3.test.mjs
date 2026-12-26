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

// Wrap the old prompt and steps in one closed disclosure. Source warnings
// remain outside it. Keep the entire original control tree in the comparison.
function compactRecipe(html) {
  const heading = '<h2 class="mt-8 font-vx-mono text-[11px] tracking-[0.12em] text-vx-fg-muted">Exact community prompt</h2>';
  const controls = '<div class="mt-8"><dl class="grid grid-cols-2 gap-3 text-[14px]">';
  const footer = '<p class="mt-3 text-[13px] text-vx-fg-muted">Nothing is charged until you press Generate. Failed generations refund in full.</p></div>';
  const notice = html.match(/<p role="note" data-source-prompt-duplicate-of="[^"]+"[^>]*>[^<]+<\/p>/)?.[0] ?? '';
  return html.replace(notice, '')
    .replace(heading, '<div class="vx-template-panel"><details class="border-t border-vx-border"><summary class="cursor-pointer py-3 text-sm font-semibold text-vx-fg-muted hover:text-vx-fg">Exact community prompt · Details</summary>')
    .replace('rows="12" dir="auto"', 'rows="8" dir="auto"')
    .replace(controls, '</details>' + notice + controls)
    .replace(footer, footer + '</div>');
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

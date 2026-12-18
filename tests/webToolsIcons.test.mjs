import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import {
  ALL_TOOLS_SECTION_DEFS,
  TOOL_ICONS,
  TOOL_ICON_DISPLAY_PX,
  TOOL_ICON_STROKE_WIDTH,
  TOOL_ICON_VIEWBOX,
  WEB_MENU_TOOL_KEYS,
  buildAllToolsSections,
  toolIconForKey,
} from '../app/veyrnox/_lib/toolIcons.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';
import { LOCALES, localizedHref } from '../lib/i18n/locales.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import site from '../lib/i18n/messages/en.mjs';

const en = await appMessagesFor('en');
const t = Object.assign((key) => en[key] ?? key, {
  label: (name) => site[`label.${name}`] ?? name,
  messages: { ...site, ...en },
});
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const require = createRequire(import.meta.url);

function loadJsx(path, mocks = {}) {
  const js = ts.transpileModule(read(path), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const output = { exports: {} };
  new Function('require', 'module', 'exports', js)(
    (id) => mocks[id] ?? require(id),
    output,
    output.exports,
  );
  return output.exports;
}

test('24x24 master covers all 9 web menu entries, 15 directory tasks, 15 related workflows, and 3 unavailable routes', () => {
  assert.equal(TOOL_ICON_VIEWBOX, '0 0 24 24');
  assert.equal(TOOL_ICON_STROKE_WIDTH, 1.75);
  assert.equal(TOOL_ICON_DISPLAY_PX, 28);
  assert.deepEqual(WEB_MENU_TOOL_KEYS, ['create', 'canvas', 'tools', 'features', 'audio', 'smartCut', 'editor', 'publish', 'cinema']);

  const requiredKeys = [
    ...WEB_MENU_TOOL_KEYS,
    'beats',
    'professional-headshot', 'background-changer', 'image-colorizer', 'owned-overlay-cleanup',
    'ai-character', 'image-motion', 'video-enhancer',
    'upscale', 'background', 'expand', 'edit', 'audio-separation', 'video-sound', 'video-upscale', 'other',
    'ai-avatar-generator', 'talking-avatar', 'ai-human-generator', 'ai-influencer-generator',
    'text-to-speech', 'ai-talking-photo-generator', 'singing-photo', 'avatar-dialogue',
    'talking-cartoon', 'talking-animals', 'ai-baby-podcast', 'ai-ad-clone',
    'product-avatar', 'product-video-generator', 'product-image-generator',
    'ai-voice-cloning', 'lip-sync', 'video-dubbing',
  ];
  for (const key of requiredKeys) {
    assert.ok(Array.isArray(TOOL_ICONS[key]) && TOOL_ICONS[key].length > 0, `missing icon paths for ${key}`);
  }
  assert.deepEqual(toolIconForKey('nonexistent-tool-key'), TOOL_ICONS.other);
});

test('All tools grouped view preserves section order, respects flags, excludes blocked tools, and avoids loops', () => {
  const fullFlags = { editor: true, publish: true, projects: true };
  const sections = buildAllToolsSections({ t, flags: fullFlags, includeToolsLauncher: true });
  assert.deepEqual(
    sections.map((s) => s.title),
    [
      'Generative AI',
      'Video editing',
      'Photo editing',
      'Music and audio',
      'Avatars and performance',
      'Products and ads',
      'Publishing and streaming',
      'File tools',
    ],
  );

  const allKeys = sections.flatMap((s) => s.items.map((item) => item.key));
  for (const blocked of ['ai-voice-cloning', 'lip-sync', 'video-dubbing']) {
    assert.ok(!allKeys.includes(blocked), `blocked feature must not appear in discovery: ${blocked}`);
  }
  assert.ok(!allKeys.includes('other'), 'More tools is hidden when no uncategorised live models exist');

  // Every visible label uses "Create", never "Make".
  for (const item of sections.flatMap((s) => s.items)) {
    assert.doesNotMatch(item.label, /\bMake\b/, `label must not use "Make": ${item.label}`);
  }

  // On /app/tools (includeToolsLauncher: false) with no uncategorised models, File tools collapses cleanly.
  const withoutLoop = buildAllToolsSections({ t, flags: fullFlags, includeToolsLauncher: false });
  assert.ok(!withoutLoop.some((s) => s.id === 'file-tools'), 'empty File tools section collapses without reordering');

  // With an uncategorised live upload model, More tools appears in File tools.
  const withUncategorised = buildAllToolsSections({
    t,
    flags: fullFlags,
    includeToolsLauncher: false,
    models: [{ id: 'custom-experimental-tool', name: 'Experimental', credits: 2, capabilities: { media: { image: { required: true } } } }],
  });
  const fileTools = withUncategorised.find((s) => s.id === 'file-tools');
  assert.deepEqual(fileTools?.items.map((i) => i.key), ['other']);

  // Respects editor and publish flags.
  const gated = buildAllToolsSections({ t, flags: { editor: false, publish: false }, includeToolsLauncher: true });
  const gatedKeys = gated.flatMap((s) => s.items.map((i) => i.key));
  assert.ok(!gatedKeys.includes('editor'));
  assert.ok(!gatedKeys.includes('video-enhancer'));
  assert.ok(!gatedKeys.includes('publish'));
  assert.ok(gatedKeys.includes('cinema'));
});

test('ToolIcon and AllToolsView render accessible 28px SVG markup, headings, lock badge, localized hrefs, and disabled semantics', () => {
  const ToolIconMod = loadJsx('app/veyrnox/_components/ToolIcon.jsx', {
    '../_lib/toolIcons.mjs': { TOOL_ICON_DISPLAY_PX, TOOL_ICON_STROKE_WIDTH, TOOL_ICON_VIEWBOX, toolIconForKey },
  });
  const enI18n = {
    useI18n: () => ({
      locale: 'en',
      t: translator('en', CATALOGS.en),
      href: (p) => localizedHref('en', p),
    }),
  };
  const AllToolsMod = loadJsx('app/veyrnox/_components/AllToolsView.jsx', {
    'next/link': { __esModule: true, default: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children) },
    './ToolIcon': ToolIconMod,
    '../../../components/I18nProvider': enI18n,
  });

  const html = renderToStaticMarkup(React.createElement(AllToolsMod.AllToolsView, {
    activeHref: '/app/create',
    sections: [
      {
        id: 'generative-ai',
        title: 'Generative AI',
        items: [
          { key: 'create', icon: 'create', label: 'Create', href: '/app/create' },
          { key: 'canvas', icon: 'canvas', label: 'Infinite Canvas', href: '/app/canvas', locked: true },
          { key: 'features', icon: 'features', label: 'Creative tools', href: '/app/features', disabled: true, status: 'Temporarily unavailable' },
        ],
      },
    ],
  }));

  assert.match(html, /aria-labelledby="vx-all-tools-sec-generative-ai"/);
  assert.match(html, /<h2 id="vx-all-tools-sec-generative-ai"[^>]*>Generative AI<\/h2>/);
  assert.match(html, /viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1\.75"/);
  assert.match(html, /aria-hidden="true" focusable="false"/);
  assert.match(html, /href="\/app\/create"[^>]*aria-label="Create"[^>]*aria-current="page"/);
  assert.match(html, /aria-label="Infinite Canvas"[^>]*aria-describedby="vx-all-tools-status-generative-ai-canvas"/);
  assert.match(html, /Plan required/);
  assert.match(html, /vx-all-tools-lock/);
  assert.match(html, /role="group" aria-disabled="true" aria-label="Creative tools"/);
  assert.match(html, /Temporarily unavailable/);
  assert.doesNotMatch(html, /href="\/app\/features"/, 'disabled tile must not render an active link');

  // Arabic locale: item.href is localized to match activeHref, and Plan required + headings translate.
  const arT = translator('ar', CATALOGS.ar);
  const arSections = buildAllToolsSections({ t: arT, flags: { editor: true, publish: true }, includeToolsLauncher: true });
  for (const sec of arSections) {
    assert.notEqual(sec.title, ALL_TOOLS_SECTION_DEFS.find((d) => d.id === sec.id)?.title, `Arabic heading must be translated: ${sec.id}`);
  }
  const AllToolsArMod = loadJsx('app/veyrnox/_components/AllToolsView.jsx', {
    'next/link': { __esModule: true, default: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children) },
    './ToolIcon': ToolIconMod,
    '../../../components/I18nProvider': {
      useI18n: () => ({
        locale: 'ar',
        t: arT,
        href: (p) => localizedHref('ar', p),
      }),
    },
  });
  const arHtml = renderToStaticMarkup(React.createElement(AllToolsArMod.AllToolsView, {
    activeHref: '/ar/social-cinema',
    sections: [
      {
        id: 'publishing-streaming',
        title: arT('tools.section.publishingStreaming'),
        items: [
          { key: 'cinema', icon: 'cinema', label: arT('label.Cinema'), href: '/social-cinema' },
          { key: 'publish', icon: 'publish', label: arT('label.Publish'), href: '/app/publish', locked: true },
        ],
      },
    ],
  }));
  assert.match(arHtml, /href="\/ar\/social-cinema"[^>]*aria-current="page"/, 'localized public href matches activeHref');
  assert.ok(arHtml.includes(CATALOGS.ar['tools.planRequired']), 'locked status uses translated tools.planRequired');
  assert.doesNotMatch(arHtml, /Plan required/, 'no raw English Plan required in Arabic');
});

test('all 11 locales provide ui.close, tools.allTools, tools.planRequired, and all 8 section headings', () => {
  const requiredKeys = [
    'ui.close',
    'tools.allTools',
    'tools.planRequired',
    ...ALL_TOOLS_SECTION_DEFS.map((sec) => sec.titleKey),
  ];
  for (const { code } of LOCALES) {
    const catalog = CATALOGS[code];
    for (const key of requiredKeys) {
      assert.ok(typeof catalog[key] === 'string' && catalog[key].trim().length > 0, `${code} missing ${key}`);
      if (code !== 'en') {
        assert.notEqual(catalog[key], CATALOGS.en[key], `${code} ${key} should be translated`);
      }
    }
  }
});

test('MobileMenu uses theme-aware focus controls, translated labels, and avoids showAllTools focus-effect re-run', () => {
  const src = read('app/veyrnox/_components/MobileMenu.js');
  assert.doesNotMatch(src, /outline-\[#146755\]/, 'dark-mode controls must use var(--vx-tool-focus), not hardcoded light #146755');
  assert.match(src, /vx-tool-control/, 'controls use .vx-tool-control focus styling');
  assert.match(src, /t\('tools\.allTools'\)/, 'All tools label uses catalog key');
  assert.match(src, /t\('ui\.close'\)/, 'Close aria-label uses catalog key');
  assert.match(src, /showAllToolsRef\.current/, 'Escape handler reads showAllToolsRef without re-running initial-focus effect');
  assert.match(src, /\}, \[open\]\);/, 'initial-focus effect depends only on [open]');
});

test('CSS defines exact light/dark palette tokens, focus rings, and rem-scaled 200% reflow grid geometry', () => {
  const css = read('app/veyrnox/veyrnox.css');
  for (const hex of [
    '#19232C', '#FFFFFF', '#F1F5F9', '#131B24',
    '#146755', '#84DFCB',
    '#E8F1FC', '#26394F', '#D2E5FA', '#354D68',
    '#EDF0F3', '#536173', '#293441', '#B6C2D0',
    '#294766', '#C6E2FF',
  ]) {
    assert.ok(css.includes(hex), `missing exact spec colour ${hex} in veyrnox.css`);
  }
  assert.match(css, /\.vx-tool-control:focus-visible\s*\{\s*outline: 2px solid var\(--vx-tool-focus\);\s*outline-offset: 2px;\s*\}/, 'controls use theme-aware focus ring (>=3:1 in dark & light)');
  assert.match(css, /minmax\(min\(100%, max\(6\.5rem, calc\(\(100% - 40px\) \/ 6\)\)\), 1fr\)/, 'web menu fits 2 cols @320px, 3 cols @375px, max 6 cols, and reflows at 200% root text');
  assert.match(css, /minmax\(min\(100%, max\(4\.875rem, calc\(\(100% - 40px\) \/ 6\)\)\), 1fr\)/, 'All tools fits 3 cols @320px, 4 cols @375px, max 6 cols, and reflows at 200% root text');
  assert.match(css, /\.vx-tool-menu-label\s*\{[^}]*font-size: 0\.875rem;/, 'menu label scales with root font-size');
  assert.match(css, /\.vx-all-tools-label\s*\{[^}]*font-size: 0\.875rem;/, 'All tools label scales with root font-size');
  assert.match(css, /\.vx-all-tools-heading\s*\{[^}]*font-size: 1\.25rem;/, 'All tools heading scales with root font-size');
  assert.match(css, /box-shadow: inset 0 0 0 2px var\(--vx-tool-focus\)/, '2px inset focus ring on compact menu');
  assert.match(css, /outline: 2px solid var\(--vx-tool-focus\);\s*outline-offset: 3px;/, '2px focus outline with 3px offset on All tools');
  assert.equal(ALL_TOOLS_SECTION_DEFS.length, 8);
});

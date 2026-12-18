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

test('ToolIcon and AllToolsView render accessible 28px SVG markup, headings, lock badge, and disabled semantics', () => {
  const ToolIconMod = loadJsx('app/veyrnox/_components/ToolIcon.jsx', {
    '../_lib/toolIcons.mjs': { TOOL_ICON_DISPLAY_PX, TOOL_ICON_STROKE_WIDTH, TOOL_ICON_VIEWBOX, toolIconForKey },
  });
  const AllToolsMod = loadJsx('app/veyrnox/_components/AllToolsView.jsx', {
    'next/link': { __esModule: true, default: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children) },
    './ToolIcon': ToolIconMod,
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
});

test('CSS defines exact light/dark palette tokens, focus rings, and 320/375px responsive grid geometry', () => {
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
  assert.match(css, /minmax\(min\(100%, 104px\), 1fr\)/, 'web menu fits 2 cols at 320px and 3 cols at 375px');
  assert.match(css, /minmax\(min\(100%, 78px\), 1fr\)/, 'All tools fits 3 cols at 320px and 4 cols at 375px');
  assert.match(css, /box-shadow: inset 0 0 0 2px var\(--vx-tool-focus\)/, '2px inset focus ring on compact menu');
  assert.match(css, /outline: 2px solid var\(--vx-tool-focus\);\s*outline-offset: 3px;/, '2px focus outline with 3px offset on All tools');
  assert.equal(ALL_TOOLS_SECTION_DEFS.length, 8);
});

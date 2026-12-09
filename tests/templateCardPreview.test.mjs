import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { ENGLISH, translator } from '../lib/i18n/translate.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { playbackMode } from '../app/veyrnox/_lib/playbackPolicy.js';

const t = translator('en', { ...ENGLISH, ...await appMessagesFor('en') });
const mod = { exports: {} };
const output = ts.transpileModule(readFileSync(new URL('../app/veyrnox/_components/TemplatePreview.js', import.meta.url), 'utf8'), { fileName: 'TemplatePreview.js', compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
new Function('require', 'module', 'exports', output)((id) => ({
  react: React,
  'react/jsx-runtime': jsx,
  '../../../components/I18nProvider.jsx': { useI18n: () => ({ t }) },
  '../_lib/playbackPolicy.js': { playbackMode },
})[id], mod, mod.exports);
const { TemplatePreview, previewState } = mod.exports;

test('a card holds a video only while it is in view', () => {
  assert.deepEqual(previewState({ inView: true, auto: true, choice: null, failed: false }), { mounted: true, play: true });
  assert.deepEqual(previewState({ inView: false, auto: true, choice: null, failed: false }), { mounted: false, play: false });
  assert.deepEqual(previewState({ inView: false, auto: true, choice: 'pause', failed: false }), { mounted: false, play: false });
});

test('with autoplay off nothing loads until it is pressed', () => {
  assert.deepEqual(previewState({ inView: true, auto: false, choice: null, failed: false }), { mounted: false, play: false });
  assert.deepEqual(previewState({ inView: true, auto: false, choice: 'play', failed: false }), { mounted: true, play: true });
});

test('a pause holds the frame, and a failed file falls back to the still', () => {
  assert.deepEqual(previewState({ inView: true, auto: true, choice: 'pause', failed: false }), { mounted: true, play: false });
  assert.deepEqual(previewState({ inView: true, auto: true, choice: null, failed: true }), { mounted: false, play: false });
});

test('before it is seen a card is its poster and a named play control, with no video to download', () => {
  const page = renderToStaticMarkup(React.createElement(TemplatePreview, { src: 'https://cdn.crun.ai/a.mp4', poster: 'https://cdn.crun.ai/a.png', name: 'Running Man' }));
  assert.match(page, /<img[^>]*src="https:\/\/cdn\.crun\.ai\/a\.png"/);
  assert.match(page, /referrerPolicy="no-referrer"/);
  assert.match(page, /<button[^>]*aria-label="Play Running Man"/);
  assert.match(page, /min-h-11 min-w-11/);
  assert.doesNotMatch(page, /<video|a\.mp4/);
});

test('a linked preview can hide its nested playback control', () => {
  const page = renderToStaticMarkup(React.createElement(TemplatePreview, { src: '/a.mp4', poster: '/a.png', name: 'Running Man', showControl: false }));
  assert.match(page, /<img[^>]*src="\/a\.png"/);
  assert.doesNotMatch(page, /<button/);
});

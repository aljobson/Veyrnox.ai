import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const nav = readFileSync('app/veyrnox/_components/music/MusicCreationTypeNav.jsx', 'utf8');

test('the Music switch exposes only the two creation jobs', () => {
  assert.match(nav, /^'use client';/);
  assert.match(nav, /href: '\/app\/music\/create'[\s\S]*labelKey: 'app\.create\.workflow\.song\.label'/);
  assert.match(nav, /href: '\/app\/music\/videos\/new'[\s\S]*labelKey: 'app\.music\.video\.new\.title'/);
  assert.match(nav, /useI18n\(\)/);
  assert.match(nav, /\{t\(type\.labelKey\)\}/);
  assert.doesNotMatch(nav, /Sound effect|VOICE_TYPES|visibleStudios|useCatalog|text-to-speech/);
  assert.equal((nav.match(/key: '/g) || []).length, 2);
});

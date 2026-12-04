import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const nav = readFileSync('app/veyrnox/_components/music/MusicCreationTypeNav.jsx', 'utf8');

test('the Music switch exposes only the two creation jobs', () => {
  assert.match(nav, /^'use client';/);
  assert.match(nav, /href: '\/app\/music\/create'[\s\S]*label: 'Make a Song'/);
  assert.match(nav, /href: '\/app\/music\/videos\/new'[\s\S]*label: 'Make an AI Video'/);
  assert.doesNotMatch(nav, /Sound effect|VOICE_TYPES|visibleStudios|useCatalog|text-to-speech/);
  assert.equal((nav.match(/key: '/g) || []).length, 2);
});

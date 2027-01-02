import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bar = readFileSync(new URL('../app/veyrnox/_components/GenerationStatusBar.js', import.meta.url), 'utf8');
const card = readFileSync(new URL('../app/veyrnox/app/create/GeneratingProgress.js', import.meta.url), 'utf8');

test('a job drawn in its own card shows its bar there, and the floating bar leaves it out', () => {
  assert.match(card, /useInlineProgress\(jobId\)/);
  assert.match(card, /\{wait && !progress\?\.overdue && /, 'the usual time is on the card once');
  assert.match(card, /<ProgressMeter percent=\{progress\.percent\} minutes=\{progress\.minutes\} overdue=\{progress\.overdue\} \/>/);
  assert.match(bar, /all\.filter\(\(row\) => !owned\.has\(row\.job_id\)\)/);
});

test('the card meter is an announced progress bar and respects reduced motion', () => {
  assert.match(bar, /export function ProgressMeter/);
  assert.match(bar, /<ProgressLine percent=\{percent\} minutes=\{minutes\} overdue=\{overdue\} \/>/);
  assert.match(bar, /role="progressbar"[^>]*aria-valuenow=\{slow \? undefined : percent\}/, 'a late job announces no figure');
  assert.match(bar, /aria-label=\{slow \|\| t\('public\.jobs\.progress\.aria'/);
  assert.match(bar, /motion-reduce:animate-none/);
  assert.match(bar, /motion-reduce:transition-none/);
});

test('the registry of card-drawn jobs adds on mount and removes on unmount', () => {
  const hook = bar.slice(bar.indexOf('export function useInlineProgress'), bar.indexOf('// Rows to show'));
  assert.match(hook, /inline = new Set\(\[\.\.\.inline, jobId\]\)/);
  assert.match(hook, /inline = new Set\(\[\.\.\.inline\]\.filter\(\(id\) => id !== jobId\)\)/);
});

test('the card clock derives elapsed time from the published submission timestamp', () => {
  assert.match(bar, /submittedAt:/);
  assert.match(card, /Date\.now\(\) - progress\.submittedAt/);
  assert.doesNotMatch(card, /elapsedMs/);
});

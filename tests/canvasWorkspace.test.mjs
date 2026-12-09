import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STUDIO_DESTINATIONS } from '../app/veyrnox/_lib/studioNavigation.js';
import {
  canvasStorageKey,
  canvasWorkspaceFromStarter,
  emptyCanvasWorkspace,
  parseCanvasWorkspace,
  serializeCanvasWorkspace,
  withCanvasModelDefaults,
} from '../app/veyrnox/_lib/canvasWorkspace.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Infinite Canvas is a visible standalone Studio while the old Film Studio stays independent', () => {
  const destination = STUDIO_DESTINATIONS.find(item => item.key === 'canvas');
  assert.deepEqual([destination?.href, destination?.nav], ['/app/canvas', undefined]);
  assert.match(read('app/veyrnox/app/canvas/page.js'), /<CanvasWorkspace requestedStarter=\{requestedStarter\}/);
  assert.match(read('app/veyrnox/_components/canvas/CanvasWorkspace.js'), /<FilmCanvas[^>]+showHeader=\{false\}/);
});

test('Canvas browser storage is account-scoped and validates the saved graph', () => {
  const film = canvasWorkspaceFromStarter('film');
  assert.equal(parseCanvasWorkspace(serializeCanvasWorkspace(film)).canvas.nodes.length, 4);
  assert.equal(parseCanvasWorkspace('{bad').canvas.nodes.length, 0);
  assert.equal(parseCanvasWorkspace(JSON.stringify({ version: 1, kind: 'film', canvas: { nope: true } })).canvas.nodes.length, 0);
  assert.notEqual(canvasStorageKey('alice'), canvasStorageKey('bob'));
  assert.match(canvasStorageKey(null), /guest$/);
});

test('Canvas fills generation cards with suitable catalog defaults without changing the graph', () => {
  const workspace = canvasWorkspaceFromStarter('music-video');
  const models = [
    { id: 'image-a', kind: 'image', takesPrompt: true, durations: [] },
    { id: 'video-a', kind: 'video', takesPrompt: true, durations: [10] },
  ];
  const next = withCanvasModelDefaults(workspace, models);
  assert.equal(next.canvas.nodes.find(node => node.type === 'image').model, 'image-a');
  assert.equal(next.canvas.nodes.find(node => node.type === 'video').model, 'video-a');
  assert.equal(next.canvas.edges.length, workspace.canvas.edges.length);
  assert.equal(withCanvasModelDefaults(next, models), next);
  assert.equal(emptyCanvasWorkspace().canvasKind, 'blank');
});

test('Music Video links to its visual Canvas starter and the user surface has no raw-data controls', () => {
  const video = read('app/veyrnox/_components/music/video/VideoNew.jsx');
  const workspace = read('app/veyrnox/_components/canvas/CanvasWorkspace.js');
  assert.match(video, /href="\/app\/canvas\?starter=music-video"/);
  assert.doesNotMatch(workspace, />\s*(Import|Export) (JSON|data)/i);
});

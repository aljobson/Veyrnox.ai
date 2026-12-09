import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addFilmCanvasNode,
  connectFilmCanvasNodes,
  duplicateFilmCanvasBranch,
  emptyFilmCanvas,
  filmCanvasGenerationPrompt,
  removeFilmCanvasNode,
  setFilmCanvasZoom,
  starterFilmCanvas,
  starterMusicVideoCanvas,
  updateFilmCanvasNode,
  validFilmCanvas,
} from '../app/veyrnox/_lib/filmCanvas.js';
import { emptyFilm } from '../app/veyrnox/_lib/filmStudio.js';
import { parseFilm } from '../app/veyrnox/_lib/filmStudioStorage.js';

test('Film Canvas creates, moves and connects a reference workflow without cycles', () => {
  let canvas = emptyFilmCanvas();
  canvas = addFilmCanvasNode(canvas, 'prompt', { title: 'Direction', body: 'Soft morning light.' });
  canvas = addFilmCanvasNode(canvas, 'image', { title: 'Look development', model: 'image-model' });
  canvas = connectFilmCanvasNodes(canvas, 'prompt-1', 'image-1');
  assert.equal(filmCanvasGenerationPrompt(canvas, 'image-1'), 'Soft morning light.');
  assert.equal(canvas.edges.length, 1);
  assert.equal(connectFilmCanvasNodes(canvas, 'prompt-1', 'image-1'), canvas, 'duplicate connections are idempotent');
  assert.throws(() => connectFilmCanvasNodes(canvas, 'image-1', 'prompt-1'), /generation nodes/);
  canvas = addFilmCanvasNode(canvas, 'video', { title: 'Animate' });
  canvas = connectFilmCanvasNodes(canvas, 'image-1', 'video-1');
  assert.throws(() => connectFilmCanvasNodes(canvas, 'video-1', 'image-1'), /circular workflow/);
  canvas = updateFilmCanvasNode(canvas, 'image-1', { x: 701.7, y: -20, result: 'job-owned-123' });
  assert.deepEqual([canvas.nodes[1].x, canvas.nodes[1].y, canvas.nodes[1].result], [702, 0, 'job-owned-123']);
  assert.equal(validFilmCanvas(canvas), true);
});

test('duplicating a branch preserves its incoming references and deletion removes its edges', () => {
  let canvas = starterFilmCanvas({ script: 'A quiet room.', stack: { image: 'image-a', video: 'video-b' } }, { prompt: 'Shot direction', reference: 'Visual reference', image: 'Develop the look', video: 'Create the shot' });
  const incoming = canvas.edges.filter(edge => edge.target === 'image-1').length;
  canvas = duplicateFilmCanvasBranch(canvas, 'image-1', 'branch');
  const branch = canvas.nodes.at(-1);
  assert.equal(branch.title, 'Develop the look branch');
  assert.equal(canvas.edges.filter(edge => edge.target === branch.id).length, incoming);
  canvas = removeFilmCanvasNode(canvas, branch.id);
  assert.equal(canvas.nodes.some(node => node.id === branch.id), false);
  assert.equal(canvas.edges.some(edge => edge.source === branch.id || edge.target === branch.id), false);
});

test('music-video starter connects song, performer and direction to visual generation nodes', () => {
  const canvas = starterMusicVideoCanvas(emptyFilm(), {
    direction: 'Direction', directionBody: 'A neon performance that grows more intimate.', song: 'Song', performer: 'Performer', image: 'Look', video: 'Shot',
  });
  assert.deepEqual(canvas.nodes.map(node => node.type), ['prompt', 'reference', 'reference', 'image', 'video']);
  assert.equal(canvas.edges.length, 5);
  assert.equal(filmCanvasGenerationPrompt(canvas, 'image-1'), 'A neon performance that grows more intimate.');
  assert.equal(filmCanvasGenerationPrompt(canvas, 'video-1'), 'A neon performance that grows more intimate.');
});

test('Film Canvas bounds zoom and validates stored graph data', () => {
  const canvas = setFilmCanvasZoom(emptyFilmCanvas(), 4);
  assert.equal(canvas.zoom, 1.8);
  assert.equal(validFilmCanvas({ ...canvas, nodes: [{ id: 'bad/url' }] }), false);
  const film = emptyFilm();
  film.canvas = starterFilmCanvas(film);
  assert.equal(parseFilm(JSON.stringify(film)).canvas.edges.length, 3);
  assert.throws(() => parseFilm(JSON.stringify({ ...film, canvas: { ...film.canvas, zoom: 9 } })), /valid Film Studio export/);
  const legacy = { ...emptyFilm() };
  delete legacy.canvas;
  assert.deepEqual(parseFilm(JSON.stringify(legacy)).canvas, emptyFilmCanvas());
  const cyclic = {
    version: 1, zoom: 1,
    nodes: [
      { id: 'image-1', type: 'image', title: 'One', body: '', model: '', result: '', x: 0, y: 0 },
      { id: 'video-1', type: 'video', title: 'Two', body: '', model: '', result: '', x: 300, y: 0 },
    ],
    edges: [
      { id: 'edge-1', source: 'image-1', target: 'video-1' },
      { id: 'edge-2', source: 'video-1', target: 'image-1' },
    ],
  };
  assert.equal(validFilmCanvas(cyclic), false);
});

test('Film Studio exposes the accessible Canvas view and generation handoff', () => {
  const workspace = readFileSync(new URL('../app/veyrnox/_components/film/FilmWorkspace.js', import.meta.url), 'utf8');
  const canvas = readFileSync(new URL('../app/veyrnox/_components/film/FilmCanvas.js', import.meta.url), 'utf8');
  const messages = readFileSync(new URL('../lib/i18n/messages/app/en/film-workspace.mjs', import.meta.url), 'utf8');
  assert.match(workspace, /app\.film\.canvas\.title/);
  assert.match(workspace, /<FilmCanvas/);
  for (const key of ['workspace', 'startConnectionAria', 'duplicate', 'handoff', 'intro']) assert.match(canvas, new RegExp(`app\\.film\\.canvas\\.${key}`));
  assert.match(messages, /Opening a node never submits a generation/);
});

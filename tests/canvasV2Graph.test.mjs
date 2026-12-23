import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANVAS_V2_LIMITS,
  addCanvasV2Node,
  autoLayoutCanvasV2,
  canvasV2Inputs,
  canvasV2PromptFor,
  canvasV2StorageKey,
  connectCanvasV2,
  disconnectCanvasV2,
  emptyCanvasV2,
  fitCanvasV2,
  parseCanvasV2,
  parseWorkspaceAny,
  removeCanvasV2Node,
  serializeCanvasV2,
  updateCanvasV2Node,
  upgradeV1Canvas,
  visibleCanvasV2Nodes,
  zoomCanvasV2,
} from '../app/veyrnox/_lib/canvasV2Graph.mjs';
import { CANVAS_V2_EXAMPLE_ASSETS, FOREST_RELAY_MEDIA_CLEARED, forestRelayExample } from '../app/veyrnox/_lib/canvasV2Examples.mjs';
import { canvasWorkspaceFromStarter, serializeCanvasWorkspace } from '../app/veyrnox/_lib/canvasWorkspace.js';

const NOW = 1_700_000_000_000;
const titles = { board: 'Forest Relay', characterSheet: '01 Character Sheet', sceneA: '02 Scene A', sceneB: '03 Scene B', film: '04 Film' };

test('V2 storage is per account and separate from the V1 key', () => {
  assert.equal(canvasV2StorageKey('alice'), 'veyrnox:canvas:v2:alice');
  assert.equal(canvasV2StorageKey(null), 'veyrnox:canvas:v2:guest');
});

test('a saved V2 canvas round-trips and bad input never throws', () => {
  const example = forestRelayExample(titles, NOW);
  assert.deepEqual(parseCanvasV2(serializeCanvasV2(example), { allowList: CANVAS_V2_EXAMPLE_ASSETS, now: NOW }), example);
  assert.equal(parseCanvasV2('{bad'), null);
  assert.equal(parseCanvasV2(JSON.stringify({ version: 1 })), null);
  assert.equal(parseCanvasV2(null), null);
});

test('loading drops unsafe media, foreign URLs, bad ids and edges into prompt nodes', () => {
  const parsed = parseCanvasV2({
    version: 2, kind: 'blank', viewport: { x: 0, y: 0, zoom: 99 },
    nodes: [
      { id: 'prompt-1', type: 'prompt', title: 'P', body: 'b', x: 0, y: 0 },
      { id: 'image-1', type: 'image', title: 'I', body: '', x: 1, y: 1, media: { kind: 'image', staticSrc: 'https://evil.example/x.jpg' } },
      { id: 'image-2', type: 'image', title: 'I2', body: '', x: 1, y: 1, media: { kind: 'image', staticSrc: '/showcase/not-listed.jpg' } },
      { id: 'Bad Id', type: 'image', title: '', body: '', x: 0, y: 0 },
      { id: 'video-1', type: 'video', title: 'V', body: '', x: 0, y: 0, run: { state: 'queued' } },
    ],
    edges: [
      { id: 'edge-1', from: 'image-1', to: 'prompt-1' },
      { id: 'edge-2', from: 'prompt-1', to: 'image-1' },
      { id: 'edge-3', from: 'image-1', to: 'prompt-1' },
    ],
  }, { now: NOW });
  assert.equal(parsed.viewport.zoom, 1.8);
  assert.deepEqual(parsed.nodes.map(node => node.id), ['prompt-1', 'image-1', 'image-2', 'video-1']);
  assert.equal(parsed.nodes[1].media, undefined);
  assert.equal(parsed.nodes[2].media, undefined);
  assert.deepEqual(parsed.nodes[3].run, { state: 'idle' }, 'a queued run without a job id is not resumable');
  assert.deepEqual(parsed.edges, [{ id: 'edge-2', from: 'prompt-1', to: 'image-1' }]);
});

test('a mid-flight pricing state reloads as idle and a cut-off send as an unclear failure, so nothing resubmits on load', () => {
  const parsed = parseCanvasV2({ version: 2, kind: 'blank', viewport: {}, nodes: [
    { id: 'image-1', type: 'image', title: '', body: '', x: 0, y: 0, run: { state: 'submitting', idempotencyKey: 'idem-test-1' } },
    { id: 'image-2', type: 'image', title: '', body: '', x: 0, y: 0, run: { state: 'running', jobId: 'job_1' } },
  ], edges: [] });
  assert.equal(parsed.nodes[0].run.state, 'failed');
  assert.equal(parsed.nodes[0].run.idempotencyKey, 'idem-test-1');
  assert.deepEqual(parsed.nodes[1].run, { state: 'running', jobId: 'job_1' });
});

test('node patches keep job media but reject untrusted static download URLs', () => {
  let workspace = addCanvasV2Node(emptyCanvasV2('blank', NOW), 'image', {}, NOW);
  const id = workspace.nodes[0].id;
  workspace = updateCanvasV2Node(workspace, id, { media: { kind: 'image', jobId: 'job_1' } }, NOW);
  assert.deepEqual(workspace.nodes[0].media, { kind: 'image', jobId: 'job_1' });
  workspace = updateCanvasV2Node(workspace, id, { media: { kind: 'image', staticSrc: 'https://evil.example/file.jpg' } }, NOW);
  assert.equal(workspace.nodes[0].media, undefined);
  const allowed = CANVAS_V2_EXAMPLE_ASSETS[0];
  workspace = updateCanvasV2Node(workspace, id, { media: { kind: 'image', staticSrc: allowed } }, NOW, CANVAS_V2_EXAMPLE_ASSETS);
  assert.deepEqual(workspace.nodes[0].media, { kind: 'image', staticSrc: allowed });
});

test('a V1 canvas upgrades once to V2 with from/to edges; V2 wins when both exist', () => {
  const v1 = serializeCanvasWorkspace(canvasWorkspaceFromStarter('film'));
  const upgraded = upgradeV1Canvas(v1, { now: NOW });
  assert.equal(upgraded.version, 2);
  assert.equal(upgraded.kind, 'film');
  assert.equal(upgraded.nodes.length, 4);
  assert.ok(upgraded.edges.length > 0);
  for (const edge of upgraded.edges) assert.ok(edge.from && edge.to && !('source' in edge));
  const example = serializeCanvasV2(forestRelayExample(titles, NOW));
  assert.equal(parseWorkspaceAny(example, v1, { allowList: CANVAS_V2_EXAMPLE_ASSETS }).kind, 'example');
  assert.equal(parseWorkspaceAny(null, v1).kind, 'film');
  assert.equal(parseWorkspaceAny(null, null), null);
});

test('connections go into generation nodes only, with no duplicates or loops', () => {
  let ws = emptyCanvasV2('blank', NOW);
  ws = addCanvasV2Node(ws, 'prompt', { title: 'P', body: 'A fox' }, NOW);
  ws = addCanvasV2Node(ws, 'image', { title: 'I' }, NOW);
  ws = addCanvasV2Node(ws, 'video', { title: 'V' }, NOW);
  const [prompt, image, video] = ws.nodes.map(node => node.id);
  ws = connectCanvasV2(ws, prompt, image, NOW);
  ws = connectCanvasV2(ws, image, video, NOW);
  assert.equal(ws.edges.length, 2);
  assert.equal(connectCanvasV2(ws, prompt, image, NOW), ws, 'duplicate');
  assert.equal(connectCanvasV2(ws, video, image, NOW), ws, 'loop');
  assert.equal(connectCanvasV2(ws, image, prompt, NOW), ws, 'into a prompt');
  assert.deepEqual(canvasV2Inputs(ws, image).map(node => node.id), [prompt]);
  ws = updateCanvasV2Node(ws, image, { body: 'at dawn' }, NOW);
  assert.equal(canvasV2PromptFor(ws, image), 'A fox\n\nat dawn');
  const removed = removeCanvasV2Node(ws, image, NOW);
  assert.equal(removed.edges.length, 0);
  assert.equal(disconnectCanvasV2(ws, ws.edges[0].id, NOW).edges.length, 1);
  assert.equal(ws.nodes.length, 3, 'the original is unchanged');
});

test('the node limit holds and new nodes never stack on top of each other', () => {
  let ws = emptyCanvasV2('blank', NOW);
  for (let i = 0; i < CANVAS_V2_LIMITS.nodes + 5; i += 1) ws = addCanvasV2Node(ws, 'image', {}, NOW);
  assert.equal(ws.nodes.length, CANVAS_V2_LIMITS.nodes);
  assert.equal(new Set(ws.nodes.map(node => `${node.x},${node.y}`)).size, ws.nodes.length);
});

test('auto layout puts inputs left of what they feed, and fit and zoom keep the view sensible', () => {
  const example = forestRelayExample(titles, NOW);
  const shuffled = { ...example, nodes: example.nodes.map(node => ({ ...node, x: 9000, y: 9000 })) };
  const laid = autoLayoutCanvasV2(shuffled, NOW);
  const at = id => laid.nodes.find(node => node.id === id);
  assert.ok(at('character-sheet').x < at('scene-a').x);
  assert.ok(at('scene-a').x < at('multi-shot-film').x);
  assert.equal(at('scene-a').x, at('scene-b').x);
  const fit = fitCanvasV2(example.nodes, 1280, 720);
  assert.ok(fit.zoom > 0.04 && fit.zoom <= 1);
  assert.equal(visibleCanvasV2Nodes(example.nodes, fit, 1280, 720).length, 4);
  assert.equal(visibleCanvasV2Nodes(example.nodes, { x: -100000, y: 0, zoom: 1 }, 1280, 720).length, 0);
  const zoomed = zoomCanvasV2({ x: 0, y: 0, zoom: 1 }, 2, { x: 100, y: 100 });
  assert.equal(zoomed.zoom, 1.8);
  assert.equal(zoomCanvasV2({ x: 0, y: 0, zoom: 1 }, 0.0001).zoom, 0.04);
});

test('Forest Relay is the original 4-node example: real media on every node, no spend, assets not yet cleared', () => {
  const example = forestRelayExample(titles, NOW);
  assert.equal(example.kind, 'example');
  assert.deepEqual(example.nodes.map(node => [node.id, node.type, node.x, node.y]), [
    ['character-sheet', 'image', 0, 128], ['scene-a', 'image', 384, 0], ['scene-b', 'image', 384, 256], ['multi-shot-film', 'video', 768, 128],
  ]);
  for (const node of example.nodes) {
    assert.ok(node.media?.staticSrc, `${node.id} has a preview`);
    assert.equal(node.run, undefined, 'nothing is queued or charged on load');
  }
  assert.deepEqual(example.edges.filter(edge => edge.to === 'multi-shot-film').map(edge => edge.from), ['character-sheet', 'scene-a', 'scene-b']);
  assert.match(example.nodes[3].body, /^Core task · Create an 8-second chase/);
  assert.equal(example.nodes[3].settings.duration, 8, 'card 04 asks for the 8 s clip Veo Lite makes');
  assert.doesNotMatch(example.nodes[3].body, /\b(1[0-9]|[2-9][0-9])\s?s\b|30-second/, 'no beat past 8 s');
  assert.doesNotMatch(JSON.stringify(example), /tunee/i);
  assert.equal(FOREST_RELAY_MEDIA_CLEARED, false, 'flip only after the owner confirms provenance (ARCHITECTURE §6.4)');
});

test('selecting a card pans the least distance to leave room for its toolbar above and its composer below', async () => {
  const { CANVAS_V2_NODE, canvasV2FreeArea, revealCanvasV2Node } = await import('../app/veyrnox/_lib/canvasV2Graph.mjs');
  const desktop = { width: 1180, height: 836 };
  const free = canvasV2FreeArea(desktop);
  assert.deepEqual(free, { left: 12, top: 64, right: 1168, bottom: 444 });
  const view = { x: 0, y: 0, zoom: 1 };
  assert.equal(revealCanvasV2Node(view, { x: 100, y: 100 }, desktop), view, 'a card already in view does not move the board');
  assert.deepEqual(revealCanvasV2Node(view, { x: 1000, y: 100 }, desktop), { x: free.right - 1000 - CANVAS_V2_NODE.width, y: 0, zoom: 1 });
  assert.deepEqual(revealCanvasV2Node(view, { x: 100, y: 20 }, desktop), { x: 0, y: 44, zoom: 1 }, 'room for the toolbar');
});

test('the composer sits under its card, and is always whole inside the board', async () => {
  const { canvasV2ComposerPlace } = await import('../app/veyrnox/_lib/canvasV2Graph.mjs');
  const desktop = { width: 1180, height: 836 };
  const under = canvasV2ComposerPlace({ left: 400, width: 320, bottom: 300 }, desktop);
  assert.equal(under.top, 308);
  assert.equal(under.left + under.width / 2, 560, 'centred on its card');
  for (const size of [desktop, { width: 390, height: 780 }, { width: 700, height: 460 }]) {
    for (const rect of [{ left: -900, width: 320, bottom: -400 }, { left: 3000, width: 320, bottom: 5000 }]) {
      for (const expanded of [false, true]) {
        const place = canvasV2ComposerPlace(rect, size, expanded);
        assert.ok(place.left >= 0 && place.left + place.width <= size.width, 'inside sideways');
        assert.ok(place.top >= 0 && place.top + place.height <= size.height - 84, 'above the dock');
      }
    }
  }
});

test('a linked card joins the right way round, and only finished Library pictures count as references', async () => {
  const { addLinkedCanvasV2Node, canvasV2ImageReferences, emptyCanvasV2, addCanvasV2Node } = await import('../app/veyrnox/_lib/canvasV2Graph.mjs');
  const job = '11111111-1111-4111-8111-111111111111';
  const start = addCanvasV2Node(emptyCanvasV2(), 'video', { title: 'Clip', x: 0, y: 0 });
  const clip = start.nodes[0].id;
  const before = addLinkedCanvasV2Node(start, clip, 'image', 'before', { media: { kind: 'image', jobId: job } });
  assert.deepEqual(before.edges.map(edge => [edge.from, edge.to]), [[before.nodes[1].id, clip]]);
  assert.deepEqual(canvasV2ImageReferences(before, clip), [job]);
  const after = addLinkedCanvasV2Node(before, clip, 'audio', 'after');
  assert.deepEqual([after.edges[1].from, after.edges[1].to], [clip, after.nodes[2].id]);
  const empty = addLinkedCanvasV2Node(start, clip, 'image', 'before');
  assert.deepEqual(canvasV2ImageReferences(empty, clip), [], 'a card with no finished picture is not a reference');
  assert.equal(addLinkedCanvasV2Node(start, 'missing', 'image', 'after'), start);
});

test('a new card never lands on top of another card', async () => {
  const { openCanvasV2Spot, CANVAS_V2_NODE } = await import('../app/veyrnox/_lib/canvasV2Graph.mjs');
  const empty = { nodes: [] };
  assert.deepEqual(openCanvasV2Spot(empty, { x: 10, y: 20 }), { x: 10, y: 20 });
  const one = { nodes: [{ id: 'a', x: 0, y: 0 }] };
  assert.deepEqual(openCanvasV2Spot(one, { x: 900, y: 0 }), { x: 900, y: 0 }, 'a clear spot stays put');
  const moved = openCanvasV2Spot(one, { x: 20, y: 30 });
  const clear = (a, b) => Math.abs(a.x - b.x) >= CANVAS_V2_NODE.width + 16 || Math.abs(a.y - b.y) >= CANVAS_V2_NODE.height + 16;
  assert.ok(clear(moved, one.nodes[0]), 'an occupied spot moves clear');
  const crowded = { nodes: Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, x: (i % 6) * 100, y: Math.floor(i / 6) * 100 })) };
  const far = openCanvasV2Spot(crowded, { x: 0, y: 0 });
  assert.ok(crowded.nodes.every(node => clear(far, node)), 'still finds open space on a crowded board');
});

test('a send cut off by a reload or an account switch keeps its key, so the retry is not a second charge', async () => {
  const { addCanvasV2Node, emptyCanvasV2, parseWorkspaceAny, serializeCanvasV2, updateCanvasV2Node } = await import('../app/veyrnox/_lib/canvasV2Graph.mjs');
  const { canvasV2AttemptKey } = await import('../app/veyrnox/_lib/canvasV2Run.js');
  const start = addCanvasV2Node(emptyCanvasV2(), 'image', { x: 0, y: 0 });
  const id = start.nodes[0].id;
  const reload = run => parseWorkspaceAny(serializeCanvasV2(updateCanvasV2Node(start, id, { run })), null).nodes[0].run;
  const run = reload({ state: 'submitting', idempotencyKey: 'original-key', sent: 'abc-123' });
  assert.deepEqual(run, { state: 'failed', error: 'send_failed', idempotencyKey: 'original-key', sent: 'abc-123' });
  assert.equal(canvasV2AttemptKey(run, () => 'fresh-key', 'abc-123'), 'original-key');
  assert.deepEqual(reload({ state: 'submitting' }), { state: 'idle' });
});

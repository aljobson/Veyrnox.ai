// Canvas V2 graph (ADR: CANVAS-V2-ARCHITECTURE §3.1). Plain ESM with no React or browser imports, so the
// app (apps/mobile) can keep a byte-for-byte twin. Every function returns a new workspace; nothing is mutated.
// Presigned URLs, balances and tokens are never stored here: media keeps a job id or an allow-listed /showcase/ path.

export const CANVAS_V2_VERSION = 2;
export const CANVAS_V2_NODE_TYPES = ['prompt', 'reference', 'image', 'video', 'audio'];
export const CANVAS_V2_GENERATION_TYPES = ['image', 'video', 'audio'];
export const CANVAS_V2_KINDS = ['blank', 'film', 'music-video', 'example'];
export const CANVAS_V2_RUN_STATES = ['idle', 'pricing', 'confirm', 'submitting', 'queued', 'running', 'done', 'failed', 'cancelled'];
export const CANVAS_V2_LIMITS = { nodes: 80, edges: 320, title: 120, body: 12000, model: 240, error: 240, comment: 2000 };
export const CANVAS_V2_ZOOM = { min: 0.04, max: 1.8 };
// A card is a 28 px name above a 16:9 frame, so its media reads as the card itself.
export const CANVAS_V2_LABEL = 28;
export const CANVAS_V2_NODE = { width: 320, height: CANVAS_V2_LABEL + 180 };
/** Where a connection meets a card: the middle of its frame. */
export const CANVAS_V2_PORT_Y = CANVAS_V2_LABEL + 90;
export const CANVAS_V2_GRID = { column: 384, row: 256 };
const COORD = 50000;

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const safeId = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,79}$/.test(value);
const clip = (value, max) => typeof value === 'string' ? value.replace(/\0/g, '').slice(0, max) : '';
const coord = value => Number.isFinite(value) ? Math.min(COORD, Math.max(-COORD, Math.round(value))) : 0;
const clampZoom = zoom => Math.min(CANVAS_V2_ZOOM.max, Math.max(CANVAS_V2_ZOOM.min, Number.isFinite(zoom) ? zoom : 1));
const validKind = kind => CANVAS_V2_KINDS.includes(kind) || (typeof kind === 'string' && /^playbook:[a-z0-9-]{1,60}$/.test(kind));

/** A /showcase/ file that the examples list names. Anything else (a signed URL, another host) is dropped on load. */
export function allowedStaticSrc(value, allowList = []) {
  return typeof value === 'string' && /^\/showcase\/[a-z0-9-]+\.(jpg|jpeg|png|webp|mp4|mp3|m4a)$/.test(value) && allowList.includes(value);
}

export function emptyCanvasV2(kind = 'blank', now = Date.now()) {
  return { version: CANVAS_V2_VERSION, kind: validKind(kind) ? kind : 'blank', title: '', viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [], updatedAt: now };
}

function cleanSettings(value) {
  if (!object(value)) return undefined;
  const out = {};
  if (typeof value.aspect === 'string' && /^\d{1,2}:\d{1,2}$/.test(value.aspect)) out.aspect = value.aspect;
  if (Number.isInteger(value.duration) && value.duration > 0 && value.duration <= 600) out.duration = value.duration;
  if (typeof value.quality === 'string' && /^[A-Za-z0-9-]{1,24}$/.test(value.quality)) out.quality = value.quality;
  if (typeof value.refs === 'boolean') out.refs = value.refs;
  if (typeof value.audio === 'boolean') out.audio = value.audio;
  return Object.keys(out).length ? out : undefined;
}

// A saved run keeps only what a reload needs to resume polling; a mid-flight pricing or confirm state is not resumable.
// A send that was cut off may have been charged, so it comes back as an unclear failure with its key, and a retry of
// the same request replays it instead of paying twice.
function cleanRun(value) {
  if (!object(value) || !CANVAS_V2_RUN_STATES.includes(value.state)) return undefined;
  const state = ['pricing', 'confirm', 'submitting'].includes(value.state) ? 'idle' : value.state;
  const out = { state };
  if (typeof value.jobId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value.jobId)) out.jobId = value.jobId;
  if (typeof value.idempotencyKey === 'string' && /^[A-Za-z0-9_-]{8,120}$/.test(value.idempotencyKey)) out.idempotencyKey = value.idempotencyKey;
  if (typeof value.sent === 'string' && /^[a-z0-9-]{3,24}$/.test(value.sent)) out.sent = value.sent;
  if (Number.isInteger(value.confirmedCredits) && value.confirmedCredits >= 0) out.confirmedCredits = value.confirmedCredits;
  if (typeof value.error === 'string' && value.error) out.error = clip(value.error, CANVAS_V2_LIMITS.error);
  if (value.state === 'submitting' && out.idempotencyKey) return { ...out, state: 'failed', error: 'send_failed' };
  if ((state === 'queued' || state === 'running') && !out.jobId) return { state: 'idle' };
  return out;
}

function cleanMedia(value, allowList) {
  if (!object(value) || !['image', 'video', 'audio'].includes(value.kind)) return undefined;
  const out = { kind: value.kind };
  if (typeof value.jobId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value.jobId)) out.jobId = value.jobId;
  if (allowedStaticSrc(value.staticSrc, allowList)) out.staticSrc = value.staticSrc;
  if (allowedStaticSrc(value.poster, allowList)) out.poster = value.poster;
  if (Number.isFinite(value.durationSec) && value.durationSec > 0 && value.durationSec <= 3600) out.durationSec = value.durationSec;
  return out.jobId || out.staticSrc ? out : undefined;
}

function cleanNode(value, allowList) {
  if (!object(value) || !safeId(value.id) || !CANVAS_V2_NODE_TYPES.includes(value.type)) return null;
  const node = { id: value.id, type: value.type, title: clip(value.title, CANVAS_V2_LIMITS.title), body: clip(value.body, CANVAS_V2_LIMITS.body), x: coord(value.x), y: coord(value.y) };
  if (typeof value.model === 'string' && value.model) node.model = clip(value.model, CANVAS_V2_LIMITS.model);
  if (typeof value.comment === 'string' && value.comment.trim()) node.comment = clip(value.comment, CANVAS_V2_LIMITS.comment);
  const settings = cleanSettings(value.settings);
  if (settings) node.settings = settings;
  const run = cleanRun(value.run);
  if (run) node.run = run;
  const media = cleanMedia(value.media, allowList);
  if (media) node.media = media;
  return node;
}

/** True when following edges from `to` reaches `from`, so adding from→to would close a loop. */
export function wouldCycle(edges, from, to) {
  if (from === to) return true;
  const seen = new Set();
  const stack = [to];
  while (stack.length) {
    const id = stack.pop();
    if (id === from) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const edge of edges) if (edge.from === id) stack.push(edge.to);
  }
  return false;
}

function cleanEdges(edges, nodes) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const kept = [];
  const pairs = new Set();
  for (const edge of Array.isArray(edges) ? edges : []) {
    if (kept.length >= CANVAS_V2_LIMITS.edges) break;
    if (!object(edge) || !safeId(edge.id) || kept.some(item => item.id === edge.id)) continue;
    const target = byId.get(edge.to);
    if (!byId.has(edge.from) || !target || !CANVAS_V2_GENERATION_TYPES.includes(target.type)) continue;
    const pair = `${edge.from}>${edge.to}`;
    if (pairs.has(pair) || wouldCycle(kept, edge.from, edge.to)) continue;
    pairs.add(pair);
    kept.push({ id: edge.id, from: edge.from, to: edge.to });
  }
  return kept;
}

/** Reads a stored V2 workspace. Anything unreadable becomes an empty canvas; bad nodes and edges are dropped, never trusted. */
export function parseCanvasV2(raw, { allowList = [], now = Date.now() } = {}) {
  let value = raw;
  if (typeof raw === 'string') { try { value = JSON.parse(raw); } catch { return null; } }
  if (!object(value) || value.version !== CANVAS_V2_VERSION) return null;
  const nodes = [];
  for (const item of Array.isArray(value.nodes) ? value.nodes : []) {
    if (nodes.length >= CANVAS_V2_LIMITS.nodes) break;
    const node = cleanNode(item, allowList);
    if (node && !nodes.some(other => other.id === node.id)) nodes.push(node);
  }
  const viewport = object(value.viewport) ? value.viewport : {};
  return {
    version: CANVAS_V2_VERSION,
    kind: validKind(value.kind) ? value.kind : 'blank',
    title: clip(value.title, CANVAS_V2_LIMITS.title),
    viewport: { x: coord(viewport.x), y: coord(viewport.y), zoom: clampZoom(viewport.zoom) },
    nodes,
    edges: cleanEdges(value.edges, nodes),
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : now,
  };
}

/** Turns a saved V1 canvas (veyrnox:canvas:v1) into V2. Edges were source/target; the V1 key itself is never deleted. */
export function upgradeV1Canvas(raw, { now = Date.now() } = {}) {
  let value = raw;
  if (typeof raw === 'string') { try { value = JSON.parse(raw); } catch { return null; } }
  if (!object(value) || value.version !== 1 || !object(value.canvas)) return null;
  const canvas = value.canvas;
  const draft = {
    version: CANVAS_V2_VERSION,
    kind: validKind(value.kind) ? value.kind : 'blank',
    viewport: { x: 0, y: 0, zoom: clampZoom(canvas.zoom) },
    nodes: (Array.isArray(canvas.nodes) ? canvas.nodes : []).map(node => object(node) ? { id: node.id, type: node.type, title: node.title, body: node.body, x: node.x, y: node.y, model: node.model || undefined } : null),
    edges: (Array.isArray(canvas.edges) ? canvas.edges : []).map(edge => object(edge) ? { id: edge.id, from: edge.source, to: edge.target } : null),
    updatedAt: now,
  };
  return parseCanvasV2(draft, { now });
}

/** V2 first; otherwise a one-time read of V1; otherwise null so the caller can seed a starter. */
export function parseWorkspaceAny(rawV2, rawV1, options = {}) {
  return parseCanvasV2(rawV2, options) || upgradeV1Canvas(rawV1, options);
}

export function serializeCanvasV2(workspace) {
  return JSON.stringify(workspace);
}

export function canvasV2StorageKey(account) {
  return `veyrnox:canvas:v2:${account || 'guest'}`;
}

function nextId(nodes, type) {
  const used = new Set(nodes.map(node => node.id));
  let index = nodes.length + 1;
  while (used.has(`${type}-${index}`)) index += 1;
  return `${type}-${index}`;
}

const touch = (workspace, patch, now = Date.now()) => ({ ...workspace, ...patch, updatedAt: now });

/** A free spot to the right of everything, on the grid, so a new card never lands on top of another. */
export function freeSpot(workspace) {
  if (!workspace.nodes.length) return { x: 0, y: 0 };
  const right = Math.max(...workspace.nodes.map(node => node.x));
  const top = Math.min(...workspace.nodes.map(node => node.y));
  return { x: right + CANVAS_V2_GRID.column, y: top };
}

/** Returns `at` when no card sits there, else the nearest clear spot below or to the right of it. */
export function openCanvasV2Spot(workspace, at) {
  const gapX = CANVAS_V2_NODE.width + 16, gapY = CANVAS_V2_NODE.height + 16;
  const clear = spot => workspace.nodes.every(node => Math.abs(spot.x - node.x) >= gapX || Math.abs(spot.y - node.y) >= gapY);
  for (let ring = 0; ring <= 8; ring += 1) {
    for (let step = 0; step <= ring; step += 1) {
      const spot = { x: at.x + step * gapX, y: at.y + (ring - step) * gapY };
      if (clear(spot)) return spot;
    }
  }
  const last = freeSpot(workspace);
  return { x: last.x + gapX, y: last.y };
}

export function addCanvasV2Node(workspace, type, input = {}, now = Date.now()) {
  if (!CANVAS_V2_NODE_TYPES.includes(type) || workspace.nodes.length >= CANVAS_V2_LIMITS.nodes) return workspace;
  const at = Number.isFinite(input.x) && Number.isFinite(input.y) ? input : freeSpot(workspace);
  const node = cleanNode({ ...input, id: safeId(input.id) && !workspace.nodes.some(item => item.id === input.id) ? input.id : nextId(workspace.nodes, type), type, x: at.x, y: at.y }, input.allowList || []);
  return node ? touch(workspace, { nodes: [...workspace.nodes, node] }, now) : workspace;
}

export function updateCanvasV2Node(workspace, id, patch, now = Date.now(), allowList = []) {
  let changed = false;
  const nodes = workspace.nodes.map(node => {
    if (node.id !== id) return node;
    const next = { ...node, ...patch, id: node.id, type: node.type };
    if (typeof patch.title === 'string') next.title = clip(patch.title, CANVAS_V2_LIMITS.title);
    if (typeof patch.body === 'string') next.body = clip(patch.body, CANVAS_V2_LIMITS.body);
    if (typeof patch.comment === 'string') { if (patch.comment.trim()) next.comment = clip(patch.comment, CANVAS_V2_LIMITS.comment); else delete next.comment; }
    if (Number.isFinite(patch.x)) next.x = coord(patch.x);
    if (Number.isFinite(patch.y)) next.y = coord(patch.y);
    if (Object.hasOwn(patch, 'media')) {
      const media = cleanMedia(patch.media, allowList);
      if (media) next.media = media;
      else delete next.media;
    }
    changed = true;
    return next;
  });
  return changed ? touch(workspace, { nodes }, now) : workspace;
}

export function removeCanvasV2Node(workspace, id, now = Date.now()) {
  if (!workspace.nodes.some(node => node.id === id)) return workspace;
  return touch(workspace, { nodes: workspace.nodes.filter(node => node.id !== id), edges: workspace.edges.filter(edge => edge.from !== id && edge.to !== id) }, now);
}

/** Connects an input into a generation node. Duplicates, loops and edges into prompt or reference nodes are refused. */
export function connectCanvasV2(workspace, from, to, now = Date.now()) {
  const target = workspace.nodes.find(node => node.id === to);
  if (!workspace.nodes.some(node => node.id === from) || !target || !CANVAS_V2_GENERATION_TYPES.includes(target.type)) return workspace;
  if (workspace.edges.length >= CANVAS_V2_LIMITS.edges || workspace.edges.some(edge => edge.from === from && edge.to === to) || wouldCycle(workspace.edges, from, to)) return workspace;
  const used = new Set(workspace.edges.map(edge => edge.id));
  let index = workspace.edges.length + 1;
  while (used.has(`edge-${index}`)) index += 1;
  return touch(workspace, { edges: [...workspace.edges, { id: `edge-${index}`, from, to }] }, now);
}

export function disconnectCanvasV2(workspace, edgeId, now = Date.now()) {
  if (!workspace.edges.some(edge => edge.id === edgeId)) return workspace;
  return touch(workspace, { edges: workspace.edges.filter(edge => edge.id !== edgeId) }, now);
}

/** The nodes that feed `id`, in the order they were connected. */
export function canvasV2Inputs(workspace, id) {
  return workspace.edges.filter(edge => edge.to === id).map(edge => workspace.nodes.find(node => node.id === edge.from)).filter(Boolean);
}

/** The finished pictures connected to `id`, as Library job ids. Example files are not in the Library, so they are never sent. */
export function canvasV2ImageReferences(workspace, id) {
  return [...new Set(canvasV2Inputs(workspace, id).filter(node => node.media?.kind === 'image' && node.media.jobId).map(node => node.media.jobId))];
}

/** Adds a card beside `anchorId` and joins the two: `after` puts it downstream, `before` makes it an input. */
export function addLinkedCanvasV2Node(workspace, anchorId, type, side, input = {}, now = Date.now()) {
  const anchor = workspace.nodes.find(node => node.id === anchorId);
  if (!anchor) return workspace;
  const at = openCanvasV2Spot(workspace, { x: anchor.x + (side === 'after' ? 1 : -1) * CANVAS_V2_GRID.column, y: anchor.y });
  const next = addCanvasV2Node(workspace, type, { ...input, ...at }, now);
  if (next === workspace) return workspace;
  const added = next.nodes[next.nodes.length - 1].id;
  return side === 'after' ? connectCanvasV2(next, anchorId, added, now) : connectCanvasV2(next, added, anchorId, now);
}

/** Left-to-right layers by depth: inputs on the left, what they feed to the right, on the 384×256 grid. */
export function autoLayoutCanvasV2(workspace, now = Date.now()) {
  const depth = new Map();
  const depthOf = (id, trail = new Set()) => {
    if (depth.has(id)) return depth.get(id);
    if (trail.has(id)) return 0;
    trail.add(id);
    const parents = workspace.edges.filter(edge => edge.to === id).map(edge => edge.from);
    const value = parents.length ? 1 + Math.max(...parents.map(parent => depthOf(parent, trail))) : 0;
    depth.set(id, value);
    return value;
  };
  const columns = new Map();
  for (const node of workspace.nodes) {
    const column = depthOf(node.id);
    columns.set(column, [...(columns.get(column) || []), node.id]);
  }
  const tallest = Math.max(0, ...[...columns.values()].map(ids => ids.length));
  const place = new Map();
  for (const [column, ids] of columns) {
    const offset = ((tallest - ids.length) * CANVAS_V2_GRID.row) / 2;
    ids.forEach((id, row) => place.set(id, { x: column * CANVAS_V2_GRID.column, y: Math.round(offset + row * CANVAS_V2_GRID.row) }));
  }
  return touch(workspace, { nodes: workspace.nodes.map(node => ({ ...node, ...place.get(node.id) })) }, now);
}

export function canvasV2Bounds(nodes) {
  if (!nodes.length) return { minX: 0, minY: 0, maxX: CANVAS_V2_NODE.width, maxY: CANVAS_V2_NODE.height };
  return {
    minX: Math.min(...nodes.map(node => node.x)),
    minY: Math.min(...nodes.map(node => node.y)),
    maxX: Math.max(...nodes.map(node => node.x + CANVAS_V2_NODE.width)),
    maxY: Math.max(...nodes.map(node => node.y + CANVAS_V2_NODE.height)),
  };
}

/** The viewport that shows every node inside a `width`×`height` stage with `pad` pixels to spare. */
export function fitCanvasV2(nodes, width, height, pad = 56) {
  const box = canvasV2Bounds(nodes);
  const zoom = clampZoom(Math.min(1, (width - pad * 2) / (box.maxX - box.minX), (height - pad * 2) / (box.maxY - box.minY)));
  return {
    zoom,
    x: Math.round((width - (box.maxX - box.minX) * zoom) / 2 - box.minX * zoom),
    y: Math.round((height - (box.maxY - box.minY) * zoom) / 2 - box.minY * zoom),
  };
}

/** Zooms around a stage point so the spot under the pointer (or the stage centre) stays put. */
export function zoomCanvasV2(viewport, nextZoom, center = { x: 0, y: 0 }) {
  const zoom = clampZoom(nextZoom);
  const scale = zoom / viewport.zoom;
  return { zoom, x: Math.round(center.x - (center.x - viewport.x) * scale), y: Math.round(center.y - (center.y - viewport.y) * scale) };
}

/** Nodes at least partly inside the stage (plus a margin). Off-screen nodes are not rendered. */
export function visibleCanvasV2Nodes(nodes, viewport, width, height, margin = 200) {
  const left = (-viewport.x - margin) / viewport.zoom;
  const top = (-viewport.y - margin) / viewport.zoom;
  const right = (width - viewport.x + margin) / viewport.zoom;
  const bottom = (height - viewport.y + margin) / viewport.zoom;
  return nodes.filter(node => node.x + CANVAS_V2_NODE.width >= left && node.x <= right && node.y + CANVAS_V2_NODE.height >= top && node.y <= bottom);
}

/** The text sent with a generation node: connected prompt text first, then the node's own direction. Reference titles only. */
export function canvasV2PromptFor(workspace, id) {
  const node = workspace.nodes.find(item => item.id === id);
  if (!node) return '';
  const inputs = canvasV2Inputs(workspace, id).filter(input => input.type === 'prompt' && input.body.trim()).map(input => input.body.trim());
  return [...inputs, node.body.trim()].filter(Boolean).join('\n\n').slice(0, CANVAS_V2_LIMITS.body);
}

const EDGE = 12; // space kept between floating controls and the edge of the board
const ACTION_BAR = 64; // the toolbar above a selected card
const DOCK = 84; // the tool dock along the bottom
const COMPOSER = { width: 660, height: 300, tall: 560, gap: 8 };

/** The composer's size on this board. Short boards get a shorter one; it scrolls inside itself. */
export function canvasV2ComposerSize(size, expanded = false) {
  const room = Math.max(200, size.height - DOCK - ACTION_BAR);
  return { width: Math.min(COMPOSER.width, Math.max(0, size.width - EDGE * 2)), height: Math.min(expanded ? COMPOSER.tall : COMPOSER.height, room) };
}

/** Under its card and centred on it, but always whole inside the board. `rect` is the card on screen. */
export function canvasV2ComposerPlace(rect, size, expanded = false) {
  const { width, height } = canvasV2ComposerSize(size, expanded);
  const left = Math.min(Math.max(EDGE, rect.left + rect.width / 2 - width / 2), Math.max(EDGE, size.width - EDGE - width));
  const top = Math.max(EDGE, Math.min(rect.bottom + COMPOSER.gap, size.height - DOCK - height));
  return { left: Math.round(left), top: Math.round(top), width, height };
}

/** The part of the board a selected card can sit in, with its toolbar above it and its composer below. */
export function canvasV2FreeArea(size) {
  return { left: EDGE, top: ACTION_BAR, right: size.width - EDGE, bottom: size.height - DOCK - COMPOSER.gap - canvasV2ComposerSize(size).height };
}

/** Pans the least distance that brings a card into the free area. Returns the same viewport when it already fits. */
export function revealCanvasV2Node(viewport, node, size) {
  const area = canvasV2FreeArea(size), zoom = viewport.zoom;
  const left = node.x * zoom + viewport.x, top = node.y * zoom + viewport.y;
  const right = left + CANVAS_V2_NODE.width * zoom, bottom = top + CANVAS_V2_NODE.height * zoom;
  let dx = right > area.right ? area.right - right : 0;
  if (left + dx < area.left) dx = area.left - left;
  let dy = bottom > area.bottom ? area.bottom - bottom : 0;
  if (top + dy < area.top) dy = area.top - top;
  return dx || dy ? { ...viewport, x: Math.round(viewport.x + dx), y: Math.round(viewport.y + dy) } : viewport;
}

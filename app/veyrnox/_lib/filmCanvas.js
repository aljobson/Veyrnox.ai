export const FILM_CANVAS_NODE_TYPES = ['prompt', 'reference', 'image', 'video', 'audio'];
export const FILM_CANVAS_GENERATION_TYPES = ['image', 'video', 'audio'];
export const FILM_CANVAS_WORLD = { width: 6000, height: 4000 };
/** The saved zoom stays between these. A wider look (Fit on a phone) is for this visit only, so a saved canvas opens everywhere. */
export const FILM_CANVAS_ZOOM = { min: 0.4, max: 1.8, widest: 0.04 };

const NODE_WIDTH = 280;
const NODE_HEIGHT = 176;
const TITLES = {
  prompt: 'Prompt',
  reference: 'Reference',
  image: 'Image generation',
  video: 'Video generation',
  audio: 'Audio generation',
};
const safeId = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,79}$/.test(value);
const text = (value, max) => typeof value === 'string' && value.length <= max && !value.includes('\0');
const point = value => Number.isFinite(value) && value >= 0 && value <= 50000;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function graphHasCycle(nodes, edges) {
  const visiting = new Set(), visited = new Set();
  const walk = id => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const cyclic = edges.filter(edge => edge.source === id).some(edge => walk(edge.target));
    visiting.delete(id); visited.add(id);
    return cyclic;
  };
  return nodes.some(node => walk(node.id));
}

export function emptyFilmCanvas() {
  return { version: 1, zoom: 1, nodes: [], edges: [] };
}

export function validFilmCanvas(canvas) {
  if (!object(canvas) || canvas.version !== 1 || !Number.isFinite(canvas.zoom) || canvas.zoom < FILM_CANVAS_ZOOM.min || canvas.zoom > FILM_CANVAS_ZOOM.max
    || !Array.isArray(canvas.nodes) || canvas.nodes.length > 80 || !Array.isArray(canvas.edges) || canvas.edges.length > 320) return false;
  const ids = new Set();
  for (const node of canvas.nodes) {
    if (!object(node) || !safeId(node.id) || ids.has(node.id) || !FILM_CANVAS_NODE_TYPES.includes(node.type)
      || !text(node.title, 120) || !text(node.body, 12000) || !text(node.model, 240) || !text(node.result, 2000)
      || !point(node.x) || !point(node.y)) return false;
    ids.add(node.id);
  }
  const edgeIds = new Set(), pairs = new Set();
  for (const edge of canvas.edges) {
    if (!object(edge) || !safeId(edge.id) || edgeIds.has(edge.id) || !ids.has(edge.source) || !ids.has(edge.target)
      || edge.source === edge.target || !FILM_CANVAS_GENERATION_TYPES.includes(canvas.nodes.find(node => node.id === edge.target)?.type)) return false;
    const pair = `${edge.source}>${edge.target}`;
    if (pairs.has(pair)) return false;
    edgeIds.add(edge.id); pairs.add(pair);
  }
  return !graphHasCycle(canvas.nodes, canvas.edges);
}

export function filmCanvas(canvas) {
  return validFilmCanvas(canvas) ? canvas : emptyFilmCanvas();
}

function nextId(items, prefix) {
  let number = 1;
  const used = new Set(items.map(item => item.id));
  while (used.has(`${prefix}-${number}`)) number += 1;
  return `${prefix}-${number}`;
}

function defaultPosition(canvas) {
  const index = canvas.nodes.length;
  return { x: 120 + (index % 5) * 340, y: 120 + Math.floor(index / 5) * 240 };
}

function clampPosition(value, axis) {
  const maximum = axis === 'x' ? FILM_CANVAS_WORLD.width - NODE_WIDTH : FILM_CANVAS_WORLD.height - NODE_HEIGHT;
  return Math.max(0, Math.min(maximum, Math.round(Number(value) || 0)));
}

export function addFilmCanvasNode(value, type, input = {}) {
  const canvas = filmCanvas(value);
  if (!FILM_CANVAS_NODE_TYPES.includes(type)) throw new Error('Choose a valid Canvas node type.');
  if (canvas.nodes.length >= 80) throw new Error('A Canvas can contain at most 80 nodes.');
  const fallback = defaultPosition(canvas);
  const id = nextId(canvas.nodes, type);
  const node = {
    id,
    type,
    title: String(input.title || TITLES[type]).slice(0, 120),
    body: String(input.body || '').slice(0, 12000),
    model: String(input.model || '').slice(0, 240),
    result: String(input.result || '').slice(0, 2000),
    x: clampPosition(input.x ?? fallback.x, 'x'),
    y: clampPosition(input.y ?? fallback.y, 'y'),
  };
  return { ...canvas, nodes: [...canvas.nodes, node] };
}

export function updateFilmCanvasNode(value, id, patch) {
  const canvas = filmCanvas(value);
  const node = canvas.nodes.find(item => item.id === id);
  if (!node) throw new Error('That Canvas node no longer exists.');
  const next = {
    ...node,
    ...(Object.hasOwn(patch, 'title') ? { title: String(patch.title).slice(0, 120) } : {}),
    ...(Object.hasOwn(patch, 'body') ? { body: String(patch.body).slice(0, 12000) } : {}),
    ...(Object.hasOwn(patch, 'model') ? { model: String(patch.model).slice(0, 240) } : {}),
    ...(Object.hasOwn(patch, 'result') ? { result: String(patch.result).slice(0, 2000) } : {}),
    ...(Object.hasOwn(patch, 'x') ? { x: clampPosition(patch.x, 'x') } : {}),
    ...(Object.hasOwn(patch, 'y') ? { y: clampPosition(patch.y, 'y') } : {}),
  };
  return { ...canvas, nodes: canvas.nodes.map(item => item.id === id ? next : item) };
}

function reaches(canvas, from, wanted, visited = new Set()) {
  if (from === wanted) return true;
  if (visited.has(from)) return false;
  visited.add(from);
  return canvas.edges.filter(edge => edge.source === from).some(edge => reaches(canvas, edge.target, wanted, visited));
}

export function connectFilmCanvasNodes(value, source, target) {
  const canvas = filmCanvas(value);
  const sourceNode = canvas.nodes.find(node => node.id === source);
  const targetNode = canvas.nodes.find(node => node.id === target);
  if (!sourceNode || !targetNode) throw new Error('Choose two existing nodes to connect.');
  if (source === target) throw new Error('A node cannot reference itself.');
  if (!FILM_CANVAS_GENERATION_TYPES.includes(targetNode.type)) throw new Error('References connect into image, video or audio generation nodes.');
  if (canvas.edges.some(edge => edge.source === source && edge.target === target)) return canvas;
  if (reaches(canvas, target, source)) throw new Error('That connection would create a circular workflow.');
  if (canvas.edges.length >= 320) throw new Error('A Film Canvas can contain at most 320 connections.');
  const edge = { id: nextId(canvas.edges, 'edge'), source, target };
  return { ...canvas, edges: [...canvas.edges, edge] };
}

export function removeFilmCanvasEdge(value, id) {
  const canvas = filmCanvas(value);
  return { ...canvas, edges: canvas.edges.filter(edge => edge.id !== id) };
}

export function removeFilmCanvasNode(value, id) {
  const canvas = filmCanvas(value);
  return { ...canvas, nodes: canvas.nodes.filter(node => node.id !== id), edges: canvas.edges.filter(edge => edge.source !== id && edge.target !== id) };
}

export function duplicateFilmCanvasBranch(value, id, suffix = '') {
  const canvas = filmCanvas(value);
  const original = canvas.nodes.find(node => node.id === id);
  if (!original) throw new Error('That Canvas node no longer exists.');
  let next = addFilmCanvasNode(canvas, original.type, {
    ...original,
    title: [original.title, suffix].filter(Boolean).join(' '),
    x: original.x + 340,
    y: original.y + 80,
  });
  const clone = next.nodes.at(-1);
  for (const edge of canvas.edges.filter(item => item.target === id)) next = connectFilmCanvasNodes(next, edge.source, clone.id);
  return next;
}

export function setFilmCanvasZoom(value, zoom) {
  const canvas = filmCanvas(value);
  return { ...canvas, zoom: Math.max(FILM_CANVAS_ZOOM.min, Math.min(FILM_CANVAS_ZOOM.max, Math.round(Number(zoom) * 10) / 10)) };
}

/** The zoom that shows every card in a view of this size, rounded down so the last card is not cut, and where the cards start. */
export function fitFilmCanvas(value, width, height) {
  const { nodes } = filmCanvas(value);
  if (!nodes.length) return null;
  const left = Math.min(...nodes.map(node => node.x)), top = Math.min(...nodes.map(node => node.y));
  const right = Math.max(...nodes.map(node => node.x + NODE_WIDTH)), bottom = Math.max(...nodes.map(node => node.y + NODE_HEIGHT));
  const margin = width < 640 ? 16 : 40;
  const exact = Math.min(1.4, (width - margin * 2) / (right - left), (height - margin * 2) / (bottom - top));
  const steps = exact < FILM_CANVAS_ZOOM.min ? 100 : 10;
  return { zoom: Math.max(FILM_CANVAS_ZOOM.widest, Math.floor(exact * steps + 1e-9) / steps), left, top, margin };
}

export function filmCanvasGenerationPrompt(value, nodeId) {
  const canvas = filmCanvas(value);
  const node = canvas.nodes.find(item => item.id === nodeId);
  if (!node || !FILM_CANVAS_GENERATION_TYPES.includes(node.type)) return '';
  const promptSources = canvas.edges.filter(edge => edge.target === nodeId)
    .map(edge => canvas.nodes.find(item => item.id === edge.source))
    .filter(source => source?.type === 'prompt' && source.body.trim())
    .map(source => source.body.trim());
  return [...promptSources, node.body.trim()].filter(Boolean).filter((part, index, all) => all.indexOf(part) === index).join('\n\n');
}

export function starterFilmCanvas(film, titles = {}) {
  let canvas = emptyFilmCanvas();
  canvas = addFilmCanvasNode(canvas, 'prompt', { title: titles.prompt || TITLES.prompt, body: film.script || '', x: 120, y: 180 });
  canvas = addFilmCanvasNode(canvas, 'reference', { title: titles.reference || TITLES.reference, x: 120, y: 460 });
  canvas = addFilmCanvasNode(canvas, 'image', { title: titles.image || TITLES.image, model: film.stack?.image || '', x: 560, y: 220 });
  canvas = addFilmCanvasNode(canvas, 'video', { title: titles.video || TITLES.video, model: film.stack?.video || '', x: 1020, y: 300 });
  canvas = connectFilmCanvasNodes(canvas, 'prompt-1', 'image-1');
  canvas = connectFilmCanvasNodes(canvas, 'reference-1', 'image-1');
  canvas = connectFilmCanvasNodes(canvas, 'image-1', 'video-1');
  return canvas;
}

export function starterMusicVideoCanvas(film, titles = {}) {
  let canvas = emptyFilmCanvas();
  canvas = addFilmCanvasNode(canvas, 'prompt', {
    title: titles.direction || 'Creative direction', body: titles.directionBody || '', x: 140, y: 160,
  });
  canvas = addFilmCanvasNode(canvas, 'reference', {
    title: titles.song || 'Song or audio', body: titles.songBody || '', x: 140, y: 440,
  });
  canvas = addFilmCanvasNode(canvas, 'reference', {
    title: titles.performer || 'Performer or style', body: titles.performerBody || '', x: 140, y: 720,
  });
  canvas = addFilmCanvasNode(canvas, 'image', {
    title: titles.image || 'Develop the visual look', model: film.stack?.image || '', x: 650, y: 260,
  });
  canvas = addFilmCanvasNode(canvas, 'video', {
    title: titles.video || 'Plan a music-video shot', model: film.stack?.video || '', x: 1160, y: 380,
  });
  canvas = connectFilmCanvasNodes(canvas, 'prompt-1', 'image-1');
  canvas = connectFilmCanvasNodes(canvas, 'reference-2', 'image-1');
  canvas = connectFilmCanvasNodes(canvas, 'prompt-1', 'video-1');
  canvas = connectFilmCanvasNodes(canvas, 'reference-1', 'video-1');
  canvas = connectFilmCanvasNodes(canvas, 'image-1', 'video-1');
  return canvas;
}

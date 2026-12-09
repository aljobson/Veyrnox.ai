import { emptyFilm } from './filmStudio.js';
import { filmCanvas, starterFilmCanvas, starterMusicVideoCanvas, validFilmCanvas } from './filmCanvas.js';
import { withFilmStackDefaults } from './authenticatedMedia.js';

export const CANVAS_STARTERS = ['blank', 'film', 'music-video'];
const STARTERS = new Set(CANVAS_STARTERS);
const VERSION = 1;

export function emptyCanvasWorkspace() {
  return { ...emptyFilm(), canvasKind: 'blank' };
}

export function canvasWorkspaceFromStarter(kind, titles = {}) {
  const next = emptyCanvasWorkspace();
  if (kind === 'film') return { ...next, canvasKind: kind, canvas: starterFilmCanvas(next, titles) };
  if (kind === 'music-video') return { ...next, canvasKind: kind, canvas: starterMusicVideoCanvas(next, titles) };
  return next;
}

export function parseCanvasWorkspace(raw) {
  if (!raw) return emptyCanvasWorkspace();
  try {
    const value = JSON.parse(raw);
    if (value?.version !== VERSION || !STARTERS.has(value.kind) || !validFilmCanvas(value.canvas)) return emptyCanvasWorkspace();
    const next = emptyCanvasWorkspace();
    return { ...next, canvasKind: value.kind, canvas: filmCanvas(value.canvas) };
  } catch {
    return emptyCanvasWorkspace();
  }
}

export function serializeCanvasWorkspace(workspace) {
  return JSON.stringify({ version: VERSION, kind: STARTERS.has(workspace.canvasKind) ? workspace.canvasKind : 'blank', canvas: filmCanvas(workspace.canvas) });
}

export function canvasStorageKey(account) {
  return `veyrnox:canvas:v1:${account || 'guest'}`;
}

export function withCanvasModelDefaults(workspace, models) {
  const next = withFilmStackDefaults(workspace, models);
  let changed = next !== workspace;
  const nodes = next.canvas.nodes.map(node => {
    const model = node.type === 'image' ? next.stack.image : node.type === 'video' ? next.stack.video : '';
    if (node.model || !model) return node;
    changed = true;
    return { ...node, model };
  });
  return changed ? { ...next, canvas: { ...next.canvas, nodes } } : workspace;
}

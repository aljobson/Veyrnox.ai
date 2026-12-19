import { generationMimeTypes, generationSlotKind, hasGenerationSource, publicSlotMax, sourceList } from './generationSourceSlots.mjs';
import { planAttachments } from './createAttach.mjs';

// Files on the Create form that the open model would not use. They stay in `sources`, under their own kind when the model
// has no slot for them, so the form can show them, and Create waits until the person switches model or removes them.
const SLOT_ORDER = ['image', 'endImage', 'video', 'audio'];

/** Every attached file in slot order, with its place in `sources`. */
function attached(sources) {
  return SLOT_ORDER.flatMap(slot => sourceList(sources?.[slot])
    .map((source, index) => ({ slot, index, kind: generationSlotKind(slot), source })).filter(item => hasGenerationSource(item.source)));
}

/**
 * The attached files `media` cannot take. `over` marks one whose slot exists but is full.
 * @param {Record<string, object>} media
 * @param {Record<string, object|object[]>} sources
 * @param {{ positional?: boolean }} [options]  true when the form shows numbered places (template photos): the place counts, not the number of files
 */
export function leftOutFiles(media, sources, { positional = false } = {}) {
  const taken = {};
  return attached(sources).flatMap(item => {
    const spec = media?.[item.slot];
    const nth = taken[item.slot] = (taken[item.slot] || 0) + 1;
    if (spec && (positional ? item.index < publicSlotMax(spec) : nth <= publicSlotMax(spec))) return [];
    return [{ ...item, over: Boolean(spec) }];
  });
}

/** Spreads files over a model's slots. A kind with no slot stays under its own name; files past the last place stay in the first slot. */
function arrange(media, items) {
  const next = {};
  for (const kind of ['image', 'video', 'audio']) {
    const queue = items.filter(item => item.kind === kind).map(item => item.source);
    if (!queue.length) continue;
    const slots = SLOT_ORDER.filter(slot => media?.[slot] && generationSlotKind(slot) === kind);
    const placed = slots.map((slot, i) => {
      const reserve = slots.slice(i + 1).filter(other => media[other].required).length;
      return [slot, queue.splice(0, Math.min(publicSlotMax(media[slot]), Math.max(1, queue.length - reserve)))];
    }).filter(([, files]) => files.length);
    if (!placed.length) placed.push([kind, []]);
    placed[0][1].push(...queue);
    for (const [slot, files] of placed) next[slot] = files.length === 1 ? files[0] : files;
  }
  return next;
}

/**
 * Puts newly picked files on the form. They replace what was there of the same kind; other kinds stay. No file is dropped:
 * the ones the model has no place for are left out, not lost. `released` lists the replaced sources.
 * @param {Array<{ kind: string, source: object }>} items
 */
export function placeFiles(media, sources, items) {
  const kinds = new Set(items.map(item => item.kind));
  const replaced = Object.entries(sources || {}).filter(([slot]) => kinds.has(generationSlotKind(slot)));
  const kept = Object.fromEntries(Object.entries(sources || {}).filter(([slot]) => !kinds.has(generationSlotKind(slot))));
  return { sources: { ...kept, ...arrange(media, items) }, released: replaced.flatMap(([, value]) => sourceList(value)) };
}

/** The same files for a newly chosen model: moved between its slots only when that leaves fewer of them out. */
export function fitSources(media, sources) {
  const left = leftOutFiles(media, sources).length;
  if (!left) return sources;
  const next = arrange(media, attached(sources));
  return leftOutFiles(media, next).length < left ? next : sources;
}

/**
 * The model to offer for the files the open one cannot use: never a closed one, and never one that takes fewer of the files.
 * Offering is all this does; only the person's tap on Switch changes the model.
 */
export function switchOfferFor(models, current, sources, leftOut) {
  if (!current || !leftOut.length) return null;
  const isLeft = item => leftOut.some(file => file.source === item.source);
  const items = attached(sources).map(item => ({ ...item, type: generationMimeTypes(item.kind)[0] }));
  const kinds = new Set(leftOut.map(item => item.kind));
  const pool = (models || []).filter(model => model.id !== current.id && !model.gated
    && Object.keys(model.media || {}).some(slot => kinds.has(generationSlotKind(slot))));
  const plan = planAttachments(pool, current, items);
  if (!plan || !plan.assignments.some(item => isLeft(item.file)) || plan.assignments.length < items.length - leftOut.length) return null;
  return { model: plan.model, takesAll: plan.unused.length === 0 };
}

import { retiredModel } from '../../../lib/retiredModels.js';
import { shapeOrientation } from '../../../lib/videoShape.mjs';
import { audioHalf } from '../../../lib/audioHalf.mjs';
import { collapseMusicVideos } from './musicVideoGroup.mjs';
// Library filters (app/library): by job state, and by what was made.

export const STATE_TABS = ['all', 'succeeded', 'running', 'queued', 'failed'];
export const KIND_TABS = ['all', 'image', 'video', 'music', 'sound'];
export const VIEW_KEY = 'veyrnox_library_view';
export const SHAPE_TABS = ['all', 'portrait', 'landscape', 'square'];
export const VIEWS = ['grid', 'list'];

/**
 * What a row made: the file's own type once it is known, then the type the
 * server stored for it, otherwise the kind of the model that ran it (catalog,
 * or the list of retired models), so queued and failed jobs filter too.
 * @returns {'image'|'video'|'audio'|null}
 */
export function kindOfRow(row, models) {
  const mime = String(row?.mime_type || '');
  for (const kind of ['image', 'video', 'audio']) if (mime.startsWith(`${kind}/`)) return kind;
  if (['image', 'video', 'audio'].includes(row?.output_kind)) return row.output_kind;
  // The join and the shots of a music video (ADR-0381) run as models the catalog does not call video here.
  if (row?.music_video) return 'video';
  const model = Array.isArray(models) ? models.find((m) => m.id === row?.model_id) : null;
  return model?.kind || retiredModel(row?.model_id)?.kind || null;
}

/** What the Library lists: one card for each music video, and no song that is in the Music area's Trash. */
export const libraryItems = (rows) => collapseMusicVideos(rows).filter((row) => !row.music_song?.trashed);

/** The type filter a row answers to: its kind, with audio told apart as 'music' (songs) or 'sound' (effects and voices). */
export function filterKindOfRow(row, models) {
  const kind = kindOfRow(row, models);
  if (kind !== 'audio') return kind;
  return audioHalf(row, Array.isArray(models) ? models.find((m) => m.id === row.model_id)?.modality : undefined);
}

/**
 * Rows matching every filter; 'all' matches everything, unknown kinds only
 * match 'all'. `favourites` (job ids), when given, keeps only starred rows.
 */
export function filterRows(rows, { state = 'all', kind = 'all', shape = 'all', favourites = null }, models, selected = []) {
  return rows.filter((r) => (state === 'all' || r.state === state)
    && (kind === 'all' || filterKindOfRow(r, models) === kind)
    && (kind !== 'video' || shape === 'all' || shapeOrientation(r) === shape || selected.includes(r.job_id))
    && (!favourites || favourites.includes(r.job_id) || r.member_ids?.some((id) => favourites.includes(id))));
}

/** The saved layout, or 'grid' when storage is blocked or holds anything else. */
export function readView(storage) {
  try {
    const v = storage.getItem(VIEW_KEY);
    return VIEWS.includes(v) ? v : 'grid';
  } catch {
    return 'grid';
  }
}

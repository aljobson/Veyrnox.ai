import { legacyJobLabel } from './jobLabels.mjs';
// Display rows for the Library grid: from this browser's job history, and from the account list (GET /jobs).

// Turn a history entry into a display row.
export function hydrateFromHistory(h) {
  return {
    job_id: h.job_id,
    model_id: h.model_id,
    credits: h.credits,
    prompt: h.labels === 2 ? h.prompt : legacyJobLabel(h.prompt, 60),
    name: h.labels === 2 ? h.name : legacyJobLabel(h.name, 40),
    submitted_at: h.submitted_at,
    state: 'queued',
    bg: gradientFor(h.job_id),
  };
}

// One account-list entry (GET /jobs) as a display row; `h` is this browser's cached name and prompt for it, if any.
export function serverRow(j, h) {
  const cached = hydrateFromHistory({ ...h, job_id: j.job_id, model_id: j.model_id, credits: j.credits });
  return { ...cached,
    name: cached.name || legacyJobLabel(j.label, 60), prompt: cached.prompt || legacyJobLabel(j.label, 60),
    submitted_at: h.submitted_at || Date.parse(j.created_at) || undefined,
    ...(j.output_kind ? { output_kind: j.output_kind } : {}), ...(j.model_name ? { model_name: j.model_name } : {}), ...(j.swap_model_name ? { swap_model_name: j.swap_model_name } : {}),
    ...(j.song_title ? { song_title: j.song_title } : {}),
    ...(j.music_title ? { music_title: j.music_title } : {}), ...(j.music_model_name ? { music_model_name: j.music_model_name } : {}), ...(j.music_song ? { music_song: j.music_song } : {}),
    ...(j.requested_resolution ? { requested_resolution: j.requested_resolution } : {}),
    ...(j.music_video ? { music_video: j.music_video } : {}),
    video_width: j.video_width, video_height: j.video_height, shape_ambiguous: j.shape_ambiguous,
    state: j.state, refunded: j.refunded, error_code: j.error_code, has_asset: j.has_asset, held: j.held, ...(j.held ? { asset_url: undefined } : {}), asset_expires_at: j.asset_expires_at };
}

// Deterministic thumbnail placeholder based on job id — until an asset arrives.
function gradientFor(id) {
  const seed = [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) | 0, 0);
  const hue = Math.abs(seed) % 360;
  return `linear-gradient(135deg, hsl(${hue} 40% 12%), hsl(${hue} 50% 30%), hsl(${(hue + 30) % 360} 55% 55%))`;
}

// UAT 22 Dec INFO-8: every "Load more" re-fetched the state and signed link of every visible card, and the signed links
// share a 120-a-minute account budget, so paging gave /asset 429s. A row is fetched again only when it is new to the
// window or its last fetch is older than a signed link lives in the card (JobThumb's 10 minutes).
export const HYDRATE_TTL_MS = 10 * 60_000;

/** A record of when each job was last hydrated, for one account. */
export function hydrationLog(actor) {
  return { actor, at: new Map() };
}

/**
 * The rows of `window_` that need hydrating: never hydrated for this account, hydrated over HYDRATE_TTL_MS ago, or a
 * finished row that has lost its link since (the account list replaces rows with link-less copies when it loads).
 */
export function rowsToHydrate(window_, log, now = Date.now()) {
  return window_.filter((h) => {
    const at = log.at.get(h.job_id);
    if (at === undefined || now - at >= HYDRATE_TTL_MS) return true;
    return h.state === 'succeeded' && !!h.has_asset && !h.asset_url && !h.held;
  });
}

/**
 * Fetch the real state, and for a finished job its signed link, of the rows that need it. Returns the rows to merge and
 * the job ids that the gateway answered for. The caller logs those with markHydrated only once it keeps the results,
 * so a pass cancelled by a newer one, or an offline row, is fetched again next time.
 */
export async function hydrateRows(window_, log, { fetchJson, isNotFound, now = Date.now() }) {
  const done = [];
  const results = await Promise.all(rowsToHydrate(window_, log, now).map(async (h) => {
    try {
      const j = await fetchJson(`/jobs/${h.job_id}`);
      const merged = { ...h, ...j };
      if (j.state === 'succeeded') {
        try {
          const a = await fetchJson(`/jobs/${h.job_id}/asset`);
          done.push(h.job_id);
          return { ...merged, asset_url: a.url, mime_type: a.mime_type, has_asset: true, held: false, asset_expires_at: a.asset_expires_at };
        } catch (e) {
          if (e?.code === 'held') { done.push(h.job_id); return { ...merged, held: true, has_asset: false, asset_url: undefined }; }
          return merged; // No link this time (rate limited, offline): try again on the next pass.
        }
      }
      done.push(h.job_id);
      return merged;
    } catch (e) {
      // 404 is also what the route returns for a job that is not ours, or one aged out of the window. Rendering it as
      // `failed` made the card show a +credits refund delta that never happened. Offline or a 5xx: say so rather than
      // leaving every card reading QUEUED with a shimmer for a job that finished an hour ago.
      if (isNotFound(e)) done.push(h.job_id);
      return { ...hydrateFromHistory(h), state: 'unknown' };
    }
  }));
  return { results, done };
}

/** Log the jobs a kept pass hydrated. */
export function markHydrated(log, jobIds, now = Date.now()) {
  for (const id of jobIds) log.at.set(id, now);
}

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
    ...(j.music_title ? { music_title: j.music_title } : {}), ...(j.music_model_name ? { music_model_name: j.music_model_name } : {}),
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


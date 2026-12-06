// Crun's Suno vocal split (docs.crun.ai/suno-api/vocal-separation, read 2026-12-06). It only works on a song Crun's
// Suno made: it names that song's Crun task and the Suno track inside it. Vocal mode returns two stems; the music video
// uses the vocal stem to time lyrics and drive lip sync, so the request never asks for the 12-stem mode.
export const SUNO_SEPARATION_MODEL = 'suno/vocal-separatio';

const ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
const httpsUrl = (value) => (typeof value === 'string' && value.length <= 4096 && /^https:\/\/[^\s/?#]+(?:[/?#]\S*)?$/.test(value) ? value : null);

/** @returns {{ok:true, body:object}|{ok:false, error:string}} */
export function buildSunoSeparationRequest(inputs) {
    if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return { ok: false, error: 'inputs_invalid' };
    for (const key of Object.keys(inputs)) {
        if (key !== 'task_id' && key !== 'suno_id') return { ok: false, error: `inputs_key_not_allowed:${key.slice(0, 32)}` };
    }
    if (typeof inputs.task_id !== 'string' || !ID_RE.test(inputs.task_id)) return { ok: false, error: 'inputs_invalid:task_id' };
    if (typeof inputs.suno_id !== 'string' || !ID_RE.test(inputs.suno_id)) return { ok: false, error: 'inputs_invalid:suno_id' };
    return { ok: true, body: { model: SUNO_SEPARATION_MODEL, input: { task_id: inputs.task_id, suno_id: inputs.suno_id, mode: 'vocal' } } };
}

/** A finished split: the vocal stem is the output; without one the success is not trusted. */
export function interpretSeparationSuccess(task) {
    const info = task?.result?.media_info;
    const vocal = httpsUrl(info?.vocal_url);
    if (!vocal) return { ok: false, error: 'crun success without an https vocal stem' };
    return { ok: true, state: 'success', outputUrl: vocal, stems: { vocal_url: vocal, instrumental_url: httpsUrl(info?.instrumental_url) } };
}

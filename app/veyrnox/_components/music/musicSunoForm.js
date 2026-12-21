import { buildMusicDirection } from './musicStyleDirection.js';

export function initialSunoInstrumental(model) {
  return Boolean(model?.instrumental_only);
}

export const SUNO_CONTRACT = 'crun-suno-v1';

/** Song title bound when the model projection carries no title counter (matches MUSIC_TITLE_MAX). */
export const MUSIC_SONG_TITLE_MAX = 80;

export const SUNO_CONTROL_DEFAULTS = Object.freeze({
  instrumental: false,
  rightsConfirmed: false,
  sunoModel: 'v6',
  vocalGender: 'auto',
  styleWeight: 0.5,
  weirdness: 0.5,
  durationSeconds: null,
  variety: 1,
  excludeStyles: '',
});

export function isSunoContract(model) {
  return model?.provider_contract === SUNO_CONTRACT;
}

export function sunoControlsForModel(model, controls) {
  return model?.instrumental_only ? { ...controls, instrumental: true } : controls;
}

export function preserveSunoDraftText(server, local) {
  const sameIdentity = server?.id && local?.id && server.id === local.id
    && server.provider_contract === local.provider_contract;
  return sameIdentity ? { ...server, lyrics: local.lyrics, styles: local.styles, title: local.title } : server;
}

export function sunoFormatEditsUnavailable(capabilities) {
  return capabilities?.playback === true
    && (capabilities.render === false || capabilities.crop === false);
}

export function sunoLimit(model, field) {
  const counter = model?.counters?.[field];
  if (Number.isSafeInteger(counter?.max) && counter.max > 0) return counter.max;
  const limit = model?.limits?.[field];
  return Number.isSafeInteger(limit) && limit > 0 ? limit : null;
}

export function sunoDuration(model, wanted) {
  const bounds = model?.controls?.duration_seconds;
  if (!bounds) return null;
  const fallback = Number(bounds.default);
  const value = wanted !== null && wanted !== undefined && Number.isFinite(Number(wanted)) ? Number(wanted) : fallback;
  return Math.min(Number(bounds.max), Math.max(Number(bounds.min), Math.round(value)));
}

export function sunoVarietyValue(index) {
  return Math.min(4, Math.max(0, Number(index) || 0)) * 25;
}

/** The Suno model to send: the preferred one when the projection allows it, else the first allowed (a tripped model breaker removes choices). */
export function sunoModelFor(model, preferred = 'v6') {
  const list = Array.isArray(model?.controls?.suno_model) ? model.controls.suno_model : null;
  if (!list || !list.length) return preferred;
  return list.includes(preferred) ? preferred : list[0];
}

export function sunoSimpleQuoteRequest({ model, prompt, instrumental, songLanguage = 'auto' }) {
  return {
    mode: 'simple',
    provider_contract: model.provider_contract,
    model_id: model.id,
    prompt: String(prompt || '').trim(),
    instrumental: instrumental === true,
    suno_model: sunoModelFor(model),
    ...(!instrumental && songLanguage && songLanguage !== 'auto' ? { song_language: songLanguage } : {}),
  };
}

export function sunoCustomQuoteRequest({ model, draft, controls, songLanguage = 'auto' }) {
  return {
    mode: 'custom',
    provider_contract: model.provider_contract,
    draft_id: draft.id,
    draft_revision: draft.revision,
    instrumental: controls.instrumental === true,
    rights_confirmed: controls.instrumental ? false : controls.rightsConfirmed === true,
    duration_seconds: sunoDuration(model, controls.durationSeconds),
    suno_model: sunoModelFor(model, controls.sunoModel),
    vocal_gender: controls.instrumental ? 'auto' : controls.vocalGender,
    style_influence: Math.round(Number(controls.styleWeight) * 100),
    weirdness: Number(controls.weirdness),
    variety: sunoVarietyValue(controls.variety),
    exclude_styles: String(controls.excludeStyles || '').trim(),
    ...(!controls.instrumental && songLanguage && songLanguage !== 'auto' ? { song_language: songLanguage } : {}),
  };
}

/** A missing or paused model is not a plan problem; only a model that still says it needs a plan asks for one. */
export function sunoCustomBlockReason(model) {
  if (!model || model.service_available === false) return 'custom_unavailable';
  if (model.available !== false) return '';
  return model.requires_paid_plan === true ? 'plan_required' : 'custom_unavailable';
}

/** The one field the person still has to fill before Review price, or '' when the form is complete. */
export function sunoCustomMissing({ draft, controls }) {
  if (!String(draft?.styles || '').trim()) return 'style_required';
  if (controls.instrumental) return '';
  if (!String(draft?.lyrics || '').trim()) return 'lyrics_required';
  return controls.rightsConfirmed ? '' : 'rights_required';
}

export function sunoCustomReady({ model, draft, controls }) {
  if (!isSunoContract(model) || !model.generation_modes?.includes('custom') || model.available === false) return false;
  if (!draft) return false;
  return sunoCustomMissing({ draft, controls }) === '';
}

export function appendSunoStyle(current, value, max) {
  const parts = String(current || '').split(',').map((item) => item.trim()).filter(Boolean);
  if (!parts.some((item) => item.toLocaleLowerCase() === value.toLocaleLowerCase())) parts.push(value);
  return capSunoText(parts.join(', '), max);
}

export function capSunoText(value, max) {
  const points = Array.from(String(value || ''));
  return Number.isSafeInteger(max) && max >= 0 && points.length > max ? points.slice(0, max).join('') : points.join('');
}

/** The Suno voice controls a Smart Direction voice choice implies. */
export function sunoVoiceControls(voice) {
  return {
    instrumental: voice === 'Instrumental',
    vocalGender: voice === 'Female vocal' ? 'female' : voice === 'Male vocal' ? 'male' : 'auto',
  };
}

export function sunoLanguageOverhead(languages, code, { style = false } = {}) {
  if (!code || code === 'auto' || !Array.isArray(languages)) return 0;
  const entry = languages.find((item) => item?.code === code);
  const chars = style && Number.isSafeInteger(entry?.style_overhead_chars) && entry.style_overhead_chars > 0
    ? entry.style_overhead_chars
    : entry?.overhead_chars;
  return Number.isSafeInteger(chars) && chars > 0 ? chars : 0;
}

/** Preserves existing text beyond the language-adjusted cap so editing down never drops the tail. */
export function sunoEditLimit(baseMax, effectiveMax, currentValue) {
  if (!Number.isSafeInteger(baseMax)) return effectiveMax;
  const currentLen = Array.from(String(currentValue || '')).length;
  const floor = Number.isSafeInteger(effectiveMax) ? effectiveMax : baseMax;
  return Math.min(baseMax, Math.max(floor, currentLen));
}

/** Measures the full Describe prompt before truncation so switching language surfaces a visible limit alert instead of slicing silently. */
export function sunoDescribePromptState({ basePrompt, direction, promptMax, languageOverhead = 0, instrumental = false }) {
  const overhead = instrumental ? 0 : Math.max(0, Number(languageOverhead) || 0);
  const effectivePromptMax = Number.isSafeInteger(promptMax) ? Math.max(0, promptMax - overhead) : promptMax;
  const fullDirectedPrompt = buildMusicDirection(basePrompt, direction);
  const promptTooLongForLanguage = Boolean(
    !instrumental && overhead > 0 && Number.isSafeInteger(promptMax)
    && Array.from(fullDirectedPrompt.trim()).length + overhead > promptMax,
  );
  const directedPrompt = promptTooLongForLanguage
    ? fullDirectedPrompt
    : buildMusicDirection(basePrompt, direction, effectivePromptMax);
  return { effectivePromptMax, directedPrompt, promptTooLongForLanguage };
}

/** Describe vocals stay on the provider's brief path; their title only names the saved song (0697). Duration requires custom instrumental mode. */
export function sunoDescribeQuoteRequest({ model, prompt, instrumental, title = '', durationSeconds, songLanguage = 'auto' }) {
  const request = sunoSimpleQuoteRequest({ model, prompt, instrumental, songLanguage });
  if (model.controls?.title && title.trim()) request.title = title.trim();
  if (!instrumental) return request;
  if (model.controls?.duration_seconds) {
    request.duration_seconds = sunoDuration(model, durationSeconds);
    // An explicit 60-second duration otherwise looks like the legacy simple
    // sentinel. Null variety selects the supported custom path without changing
    // the provider's default variety (parseCrunMusicQuote/parseControls).
    request.variety = null;
  }
  return request;
}

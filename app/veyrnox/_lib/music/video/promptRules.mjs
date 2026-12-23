import { LOOKS, SHOT_MAX, buildProductionLook } from './storyboard.mjs';
import { templateById } from './templates.mjs';
import { plainPrompt } from '../../plainPrompt.mjs';
import { MUSIC_VIDEO_MODEL, chosenModelId, promptOver, validResolution } from './model.mjs';

// The prompt, the character and the style of a music video (MUSIC-VIDEO-FORM-01, ADR-0381 amendment). The prompt and the
// character are typed once and written into every shot that is sent. The style is a separate choice: the server's look
// carries its English direction. The app and the website both use these rules, so they send the same text.

const CHARACTER_LABEL = 'Main character:';
const tidy = (value) => (typeof value === 'string' ? value.trim() : '');
const sentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);
const length = (text) => [...text].length;

/** The text cut to `max` characters (code points), with the flag the screen shows. Nothing is cut without that flag. */
export function limitText(value, max) {
  const text = typeof value === 'string' ? value : '';
  const chars = [...text];
  return chars.length > max ? { text: chars.slice(0, max).join(''), cut: true } : { text, cut: false };
}

/** The text one shot carries: the shot, then the character, then the prompt as Create a Video sends it. Empty parts add nothing. */
export function composeShot(shot, { prompt = '', character = '' } = {}) {
  const who = tidy(character);
  return [tidy(shot), who ? `${CHARACTER_LABEL} ${sentence(who)}` : '', plainPrompt(prompt)].filter(Boolean).join(' ');
}

export const composeShots = (shots, words) => shots.map((shot) => composeShot(shot, words));

/**
 * The shots the words push past the limit: which shot, its length once composed, how far over it is and the limit it is over.
 * A shot has its own limit, and some models take less than a full look and a full shot together.
 */
export function overflowingShots(shots, words, { look = '', model = MUSIC_VIDEO_MODEL } = {}) {
  return composeShots(shots, words).flatMap((text, index) => {
    const size = length(text), over = Math.max(size - SHOT_MAX, promptOver(model, look, text));
    return over > 0 ? [{ ordinal: index + 1, length: size, over, max: size - over }] : [];
  });
}

/** The catalog key of the style's direction: a template's look first, then the chosen style's text, or '' for none. */
export function styleKey({ lookId = null, templateId = null } = {}) {
  if (templateById(templateId)) return `app.music.video.template.${templateId}.look`;
  return LOOKS.includes(lookId) ? `app.music.video.look.${lookId}.text` : '';
}

/** A style or a prompt is enough to continue. Neither alone is the only case that blocks. */
export const hasVisual = (form) => Boolean(styleKey(form)) || tidy(form.look) !== '';

/**
 * A draft kept by build 88 put the style's text into the prompt box. Such a prompt is the style alone, so it becomes
 * the style with an empty prompt. Any other text stays as the prompt.
 */
export function migrateLegacyForm({ lookId = null, look = '', templateId = null } = {}, textOf) {
  const key = styleKey({ lookId, templateId });
  const same = key !== '' && look === textOf(key);
  return { lookId, templateId, look: same ? '' : look };
}

// Choosing a style, an idea or a template never touches the prompt or the character (MUSIC-VIDEO-FORM-01, A1).
export const afterStyleChoice = (form, lookId) => ({ ...form, lookId, templateId: null });
export const afterTemplateChoice = (form, tpl) => ({ ...form, templateId: tpl.id, mvMode: tpl.mode, lookId: null });

/** The English direction of the chosen style or template, or '' for none. `textOf` reads the English catalog. */
export function styleDirection(form, textOf) {
  const key = styleKey(form);
  return key ? tidy(textOf(key)) : '';
}

/**
 * The request body the form sends and quotes. The same function builds the quote, the press and the draft match, so
 * the text that is priced is exactly the text that is sent (MUSIC-VIDEO-FORM-01, A5).
 */
export function videoRequest({ versionId, own = false, part, mvMode, singer = null, style = '', character = '', prompt = '', shots, model = null, beat = {} }) {
  const modelId = chosenModelId(model);
  return {
    // The person's own upload is named as a source, a song made here as a version. Never both.
    [own ? 'source_id' : 'version_id']: versionId,
    start_ms: part.startMs,
    length_seconds: part.lengthSeconds,
    aspect: part.aspect,
    resolution: validResolution(part.resolution),
    look: buildProductionLook({ mode: mvMode, style, character, singer }),
    shots: composeShots(shots, { prompt, character }),
    // The default model is not named, so its request is the same as before there was a choice.
    ...(modelId ? { model: modelId } : {}),
    ...beat,
  };
}

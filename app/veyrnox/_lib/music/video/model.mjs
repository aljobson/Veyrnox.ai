// The models an AI Music Video shot can be made with (MUSIC-VIDEO-FORM-01, Part S; MUSIC-VIDEO-MODEL-CHOICE-01;
// MUSIC-VIDEO-SHOT-LENGTHS). A shot is made from text only, so every text-to-video model of Create a Video is here and
// the ones that need a photo or a source video are not. Each model has its own shot length, picture size and shapes: the
// storyboard, the cuts, the server check and the join all read them from this table. Names are the registry's
// (app/veyrnox/_lib/tokens.js) and endpoints are the ones lib/musicVideoDispatch.js and lib/musicVideoKie.js accept: tests fail if they differ.
// `promptMax` is the supplier's limit for one shot, which holds the look and the shot together.
export const DEFAULT_SHOT_SECONDS = 8;
const BOTH_SHAPES = Object.freeze(['9:16', '16:9']);
const LANDSCAPE_ONLY = Object.freeze(['16:9']);
const define = (id, name, endpoint, shotSeconds, shotResolution, promptMax, { aspects = BOTH_SHAPES, offered = true } = {}) =>
  Object.freeze({ id, name, endpoint, shotSeconds, shotResolution, promptMax, aspects, offered });

/**
 * Every text-to-video model. All of them are offered (owner decision, 21 Dec 2026: nothing in Create is unavailable);
 * `offered: false` marks a model that cannot be bought for a music video: Veo 3.1 and Veo 3.1 Fast are off sale
 * (0724, UAT C-3). Hailuo has no shape input and always
 * makes 16:9. Wan takes fewer characters than a full look and a full shot hold, so the form and the server check the two together.
 */
export const MUSIC_VIDEO_SHOT_MODELS = Object.freeze([
  define('veo-3.1-lite-kie', 'Veo 3.1 Lite', 'crun:google/veo3-1-lite-t2v', 8, '720p', 3500),
  define('veo-3.1-fast-kie', 'Veo 3.1 Fast', 'crun:google/veo3-1-fast-t2v', 8, '720p', 3500, { offered: false }),
  define('kling-2.6-pro-kie', 'Kling 2.6 Pro', 'crun:kling/v2-6', 5, '1080p', 2500),
  define('seedance-2.0-fast', 'Seedance 2.0 Fast', 'crun:bytedance/seedance2-0-fast-t2v', 5, '720p', 30000),
  define('magi-2', 'MAGI-2', 'crun:sandai/magi-2-t2v', 5, '1080p', 15000),
  define('hailuo-02-kie', 'MiniMax Hailuo 02', 'market:hailuo/02-text-to-video-standard', 6, '768p', 1500, { aspects: LANDSCAPE_ONLY }),
  define('wan-2.5-kie', 'Wan 2.5', 'market:wan/2-5-text-to-video', 5, '720p', 800),
  define('veo-3.1-kie', 'Veo 3.1', 'crun:google/veo3-1-t2v', 8, '720p', 3500, { offered: false }),
]);
/** The models a person can choose. The first is the default: the fastest one measured, and the cheapest. Choosing needs the musicVideoModels switch. */
export const MUSIC_VIDEO_MODELS = Object.freeze(MUSIC_VIDEO_SHOT_MODELS.filter((model) => model.offered));
export const MUSIC_VIDEO_MODEL = MUSIC_VIDEO_MODELS[0];

/** The model with this id, or null when it cannot make a music video. */
export const musicVideoModel = (id) => MUSIC_VIDEO_MODELS.find((model) => model.id === id) ?? null;
/** The id to keep and send: only a listed model that is not the default. null means the default. */
export const chosenModelId = (id) => (id !== MUSIC_VIDEO_MODEL.id && musicVideoModel(id) ? id : null);
/** The model a form is made with: the chosen one when it is offered and makes this shape, otherwise the default. */
export const modelForShape = (id, aspect) => {
  const model = musicVideoModel(id);
  return model?.aspects.includes(aspect) ? model : MUSIC_VIDEO_MODEL;
};

/**
 * The most characters the prompt box takes for this model: the catalog's limit, the one Create a Video shows. The table's own
 * number, which a test keeps equal, stands in when the catalog does not list the model.
 */
export const promptMaxOf = (model, catalog = []) => {
  const listed = catalog.find((row) => row.id === model.id);
  return listed?.takesPrompt && Number.isInteger(listed.promptMax) ? listed.promptMax : model.promptMax;
};

/** How many characters a look and a shot are over what the model takes in one shot, counted as the supplier's check counts them. */
export const promptOver = (model, look, shot) => Math.max(0, `${look}\n${shot}`.length - model.promptMax);

export const MUSIC_VIDEO_RESOLUTIONS = Object.freeze(['720p', '1080p']);
export const DEFAULT_RESOLUTION = '720p';

/** The output size the person chose. Anything else (an old draft, a missing value) is 720p. */
export const validResolution = (value) => (MUSIC_VIDEO_RESOLUTIONS.includes(value) ? value : DEFAULT_RESOLUTION);

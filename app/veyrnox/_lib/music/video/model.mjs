// The models an AI Music Video shot can be made with (MUSIC-VIDEO-FORM-01, Part S; MUSIC-VIDEO-MODEL-CHOICE-01). Every one
// makes shots of 8 seconds at 720p, so the storyboard does not depend on the choice. The first is the default: the
// fastest one measured, and the cheapest. Names are the registry's (app/veyrnox/_lib/tokens.js) and endpoints are the
// ones lib/musicVideoDispatch.js accepts: tests fail if they differ. Choosing needs the musicVideoModels switch.
const shot = { shotSeconds: 8, shotResolution: '720p' };
export const MUSIC_VIDEO_MODELS = Object.freeze([
  Object.freeze({ id: 'veo-3.1-lite-kie', name: 'Veo 3.1 Lite', endpoint: 'crun:google/veo3-1-lite-t2v', ...shot }),
  Object.freeze({ id: 'veo-3.1-fast-kie', name: 'Veo 3.1 Fast', endpoint: 'crun:google/veo3-1-fast-t2v', ...shot }),
]);
export const MUSIC_VIDEO_MODEL = MUSIC_VIDEO_MODELS[0];

/** The model with this id, or null when it cannot make a music video. */
export const musicVideoModel = (id) => MUSIC_VIDEO_MODELS.find((model) => model.id === id) ?? null;
/** The id to keep and send: only a listed model that is not the default. null means the default. */
export const chosenModelId = (id) => (id !== MUSIC_VIDEO_MODEL.id && musicVideoModel(id) ? id : null);

export const MUSIC_VIDEO_RESOLUTIONS = Object.freeze(['720p', '1080p']);
export const DEFAULT_RESOLUTION = '720p';

/** The output size the person chose. Anything else (an old draft, a missing value) is 720p, the size the shots are made at. */
export const validResolution = (value) => (MUSIC_VIDEO_RESOLUTIONS.includes(value) ? value : DEFAULT_RESOLUTION);

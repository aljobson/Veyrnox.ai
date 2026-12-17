// The model an AI Music Video is made with (MUSIC-VIDEO-FORM-01, Part S). It is the only model for now: every shot is
// Veo 3.1 Lite, up to 8 seconds, 720p. Choosing another model is a separate item (MUSIC-VIDEO-MODEL-CHOICE-01).
// The name is the one the model registry (app/veyrnox/_lib/tokens.js) gives this id: a test fails if they differ.
// The endpoint is the one lib/musicVideoDispatch.js accepts: a test fails if they differ.
export const MUSIC_VIDEO_MODEL = Object.freeze({
  id: 'veo-3.1-lite-kie',
  name: 'Veo 3.1 Lite',
  endpoint: 'crun:google/veo3-1-lite-t2v',
  shotSeconds: 8,
  shotResolution: '720p',
});
export const MUSIC_VIDEO_RESOLUTIONS = Object.freeze(['720p', '1080p']);
export const DEFAULT_RESOLUTION = '720p';

/** The output size the person chose. Anything else (an old draft, a missing value) is 720p, the size the shots are made at. */
export const validResolution = (value) => (MUSIC_VIDEO_RESOLUTIONS.includes(value) ? value : DEFAULT_RESOLUTION);

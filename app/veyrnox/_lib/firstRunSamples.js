// The silent films on the first-run questions, one per answer. scripts/onboarding-films draws them, and the phone app plays
// the same files (apps/mobile/src/lib/firstRunShowcaseClips.ts). This is also the order they play in when no answer is picked out.
const NAMES = {
  video: 'create-a-video',
  publish: 'publish-a-video',
  image: 'create-an-image',
  audio: 'create-a-song',
  'edit-video': 'edit-a-video',
  'edit-music': 'edit-music',
};

export const FIRST_RUN_SAMPLES = Object.freeze(Object.fromEntries(Object.entries(NAMES).map(([id, name]) =>
  [id, Object.freeze({ src: `/film/${name}.mp4`, poster: `/film/${name}.jpg` })])));
export const FIRST_RUN_SAMPLE_ORDER = Object.freeze(Object.keys(NAMES));
// "Edit video or music" is one answer on the live questions. "Not sure yet" and a skipped goal have no film of their own.
export const sampleForGoal = (goal) => (goal === 'edit' ? 'edit-video' : FIRST_RUN_SAMPLE_ORDER.find((id) => id === goal) ?? null);

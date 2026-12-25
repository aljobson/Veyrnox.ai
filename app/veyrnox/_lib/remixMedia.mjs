import { motionMedia } from './motionMedia.mjs';

// Use the first shot's reviewed poster. The short edits are silent and have
// three equal-length shots, separate from the prompts used for generation.
const firstShots = new Map([
  ['paper-city', 'question'], ['light-trail', 'orbit'],
  ['backyard-orbit', 'lost-map'], ['petal-rain', 'push'],
]);
export function remixMedia(id) {
  const first = firstShots.get(id);
  if (!first) return null;
  return { src: '/studio-remixes/' + id + '.mp4', poster: motionMedia(first) + '.jpg', cue: [0, 2.5, 5] };
}

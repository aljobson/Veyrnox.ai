import { SYNTX_100_SHOWCASE_CLIPS } from './sourceTemplateExpansion19.js';
import { SYNTX_REPLACEMENTS_SHOWCASE_CLIPS } from './sourceTemplateExpansion18.js';
import { HF_REPLACEMENTS_SHOWCASE_CLIPS } from './sourceTemplateExpansion17.js';
import { HF_PHOTO_30_SHOWCASE_CLIPS } from './sourceTemplateExpansion20.js';
import { HF_PHOTO_59_SHOWCASE_CLIPS } from './sourceTemplateExpansion21.js';
import { CATEGORY_FILL_SHOWCASE_CLIPS } from './sourceTemplateExpansion16.js';
import { SYNTX_64_SHOWCASE_CLIPS } from './sourceTemplateExpansion15.js';
import { SHOWCASE_CLIP_EXPANSION_14 } from './sourceTemplateExpansion14.js';
import { SHOWCASE_CLIP_EXPANSION_7 } from './sourceTemplateExpansion7.js';
import { SHOWCASE_CLIP_EXPANSION_8 } from './sourceTemplateExpansion8.js';
import { SHOWCASE_CLIP_EXPANSION_9 } from './sourceTemplateExpansion9.js';
import { SHOWCASE_CLIP_EXPANSION_10 } from './sourceTemplateExpansion10.js';
import { SHOWCASE_CLIP_EXPANSION_11 } from './sourceTemplateExpansion11.js';
import {
  HIGGSFIELD_90_WALL_SHOWCASE_KEYS,
  REPLACED_HIGGSFIELD_CLIP_KEYS,
  SHOWCASE_CLIP_EXPANSION_12,
} from './sourceTemplateExpansion12.js';
import { SEEDANCE_SOURCE_SHOWCASE_CLIPS } from './sourceTemplateExpansion13.js';

import { SHOWCASE_CLIP_EXPANSION_6 } from './sourceTemplateExpansion6.js';
// Public clip records intentionally use neutral asset paths and contain no
// source-platform identifiers. Provenance and encode settings remain internal:
// docs/product/showcase-clips.md
//
// Local files keep playback within the existing same-origin media policy.
import { SHOWCASE_CLIP_EXPANSION_4 } from './sourceTemplateExpansion4.js';
import { SHOWCASE_CLIP_EXPANSION_5 } from './sourceTemplateExpansion5.js';
import { SOURCE_TEMPLATES } from './sourceTemplates.js';
import { isPublishableSourcePromptTemplate } from './sourcePromptAudit.js';
import { BROKEN_TEMPLATE_IDS } from './brokenTemplateIds.js';
import { publicTemplateId } from './templateIds.js';

// Clips made here by the model each home page card opens. They are not template
// media, so they stay out of the audited source-clip manifest below. Record:
// docs/product/example-media-provenance.md
const OWN_MODEL_CLIPS = {
  'muse-video-2': {
    video: '/showcase/veyrnox-muse-lantern-boat.mp4',
    aspectRatio: '16 / 9',
    poster: '/showcase/veyrnox-muse-lantern-boat.jpg',
    title: 'Lantern boat',
    generatedOnVeyrnox: true,
  },
  'veo-3.1-lite': {
    video: '/showcase/veyrnox-veo-lite-product.mp4',
    aspectRatio: '16 / 9',
    poster: '/showcase/veyrnox-veo-lite-product.jpg',
    title: 'Product clip',
    generatedOnVeyrnox: true,
  },
};

export const AUDIT_SHOWCASE_CLIPS = {
  'product-hero-360': {
    video: '/showcase/viral-product-hero-360.mp4',
    aspectRatio: '482 / 720',
    poster: '/showcase/viral-product-hero-360.jpg',
    title: 'Product Hero 360',
    objectPosition: '50% 48%',
  },
  'wan-2.5-kie': {
    video: '/showcase/viral-high-flip.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-high-flip.jpg',
    title: 'High flip',
  },
  'nano-banana-kie': {
    video: '/showcase/viral-medieval-runway-look.mp4',
    aspectRatio: '9 / 16',
    poster: '/showcase/viral-medieval-runway-look.jpg',
    title: 'Medieval Runway Look',
    objectPosition: '50% 10%',
  },
  'kling-26': {
    video: '/showcase/viral-world-morphing.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-world-morphing.jpg',
    title: 'World morphing',
  },
  'presets': {
    video: '/showcase/viral-street-colossus.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-street-colossus.jpg',
    title: 'Street colossus',
    objectPosition: '50% 10%',
  },
  'ace-step': {
    video: '/showcase/viral-keyboard-duo-swap.mp4',
    aspectRatio: '4 / 3',
    poster: '/showcase/viral-keyboard-duo-swap.jpg',
    title: 'Keyboard Duo Swap',
  },
  'cctv-night': {
    video: '/showcase/viral-shadow-warriors.mp4',
    aspectRatio: '16 / 9',
    poster: '/showcase/viral-shadow-warriors.jpg',
    title: 'Shadow Warriors',
  },
  'sunset-drift': {
    video: '/showcase/viral-wild-ride.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-wild-ride.jpg',
    title: 'Wild ride',
  },
  'neon-alley': {
    video: '/showcase/viral-storm-starring.mp4',
    aspectRatio: '16 / 9',
    poster: '/showcase/viral-storm-starring.jpg',
    title: 'Storm Starring',
  },
  'warm-portrait': {
    video: '/showcase/viral-studio-slide.mp4',
    aspectRatio: '600 / 450',
    poster: '/showcase/viral-studio-slide.jpg',
    title: 'Studio slide',
  },
  'film-portrait': {
    video: '/showcase/viral-epic-train-doorway-scene.mp4',
    aspectRatio: '9 / 16',
    poster: '/showcase/viral-epic-train-doorway-scene.jpg',
    title: 'Epic Train Doorway Scene',
    objectPosition: '50% 20%',
  },
  'talking-head': {
    video: '/showcase/viral-fat-parkour.mp4',
    aspectRatio: '203 / 360',
    poster: '/showcase/viral-fat-parkour.jpg',
    title: 'Fat Parkour',
  },
  'clean-cutout': {
    video: '/showcase/viral-cutout.mp4',
    aspectRatio: '600 / 450',
    poster: '/showcase/viral-cutout.jpg',
    title: 'Cutout',
  },
  'editorial-flatlay': {
    video: '/showcase/viral-floating-fall.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-floating-fall.jpg',
    title: 'Floating fall',
  },
  'street-portrait': {
    video: '/showcase/viral-eyes-in.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-eyes-in.jpg',
    title: 'Eyes in',
  },
  'packshot-studio': {
    video: '/showcase/viral-smash-and-grab.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-smash-and-grab.jpg',
    title: 'Smash and grab',
  },
  'try-the-look': {
    video: '/showcase/viral-incline.mp4',
    aspectRatio: '540 / 720',
    poster: '/showcase/viral-incline.jpg',
    title: 'Incline',
  },
  'ugc-unboxing': {
    video: '/showcase/viral-selfception.mp4',
    aspectRatio: '540 / 720',
    poster: '/showcase/viral-selfception.jpg',
    title: 'Selfception',
  },
  'miniature-city': {
    video: '/showcase/viral-act-natural.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-act-natural.jpg',
    title: 'Act natural',
  },
  'product-hero': {
    video: '/showcase/viral-lacewalker.mp4',
    aspectRatio: '600 / 338',
    poster: '/showcase/viral-lacewalker.jpg',
    title: 'Lacewalker',
  },
  'noir-one-sheet': {
    video: '/showcase/viral-burning-man.mp4',
    aspectRatio: '540 / 720',
    poster: '/showcase/viral-burning-man.jpg',
    title: 'Burning man',
  },
  'saturday-cartoon': {
    video: '/showcase/viral-melting.mp4',
    aspectRatio: '600 / 600',
    poster: '/showcase/viral-melting.jpg',
    title: 'Melting',
  },
  'anime-hero': {
    video: '/showcase/viral-crazy-frog-race.mp4',
    aspectRatio: '4 / 3',
    poster: '/showcase/viral-crazy-frog-race.jpg',
    title: 'Crazy Frog Race',
  },
  'photo-to-motion': {
    video: '/showcase/veyrnox-frozen-in-motion.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/veyrnox-frozen-in-motion.jpg',
    title: 'Frozen in motion',
    generatedOnVeyrnox: true,
    objectFit: 'contain',
  },
  'runway-walk': {
    video: '/showcase/viral-fallen-angel.mp4',
    aspectRatio: '1 / 2',
    poster: '/showcase/viral-fallen-angel.jpg',
    title: 'Fallen angel',
  },
  'anime-opening': {
    video: '/showcase/viral-monster-dab.mp4',
    aspectRatio: '600 / 450',
    poster: '/showcase/viral-monster-dab.jpg',
    title: 'Monster dab',
  },
  'portal-burst': {
    video: '/showcase/viral-the-push.mp4',
    aspectRatio: '16 / 9',
    poster: '/showcase/viral-the-push.jpg',
    title: 'The Push',
  },
  'floating-castle': {
    video: '/showcase/viral-dreamworks-castle.mp4',
    aspectRatio: '76 / 135',
    poster: '/showcase/viral-dreamworks-castle.jpg',
    title: 'Dreamworks Castle',
  },
  'wall-product-hero-360': {
    video: '/showcase/viral-miniature-crew-wall.mp4',
    aspectRatio: '540 / 720',
    poster: '/showcase/viral-miniature-crew-wall.jpg',
    title: 'Miniature Crew',
    objectPosition: '50% 45%',
  },
  'wall-cctv-night': {
    video: '/showcase/viral-lidar.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-lidar.jpg',
    title: 'Lidar transition',
  },
  'wall-sunset-drift': {
    video: '/showcase/viral-boarding-pass.mp4',
    aspectRatio: '600 / 450',
    poster: '/showcase/viral-boarding-pass.jpg',
    title: 'boarding pass',
  },
  'wall-neon-alley': {
    video: '/showcase/viral-architecture-wave.mp4',
    aspectRatio: '540 / 720',
    poster: '/showcase/viral-architecture-wave.jpg',
    title: 'Architecture wave',
  },
  'wall-warm-portrait': {
    video: '/showcase/viral-a-moment-between-strangers.mp4',
    aspectRatio: '4 / 3',
    poster: '/showcase/viral-a-moment-between-strangers.jpg',
    title: 'A Moment Between Strangers',
  },
  'wall-film-portrait': {
    video: '/showcase/viral-the-last-stagecoach.mp4',
    aspectRatio: '16 / 9',
    poster: '/showcase/viral-the-last-stagecoach.jpg',
    title: 'The Last Stagecoach',
  },
  'wall-talking-head': {
    video: '/showcase/viral-clones.mp4',
    aspectRatio: '540 / 720',
    poster: '/showcase/viral-clones.jpg',
    title: 'Clones',
  },
  'wall-clean-cutout': {
    video: '/showcase/viral-vanish.mp4',
    aspectRatio: '540 / 720',
    poster: '/showcase/viral-vanish.jpg',
    title: 'Vanish',
  },
  'model-video': {
    video: '/showcase/viral-bullet-time.mp4',
    aspectRatio: '600 / 450',
    poster: '/showcase/viral-bullet-time.jpg',
    title: 'Bullet time',
  },
  'model-image': {
    video: '/showcase/viral-pearl-earring.mp4',
    aspectRatio: '1 / 2',
    poster: '/showcase/viral-pearl-earring.jpg',
    title: 'Pearl earring',
  },
  'model-audio': {
    video: '/showcase/viral-superstar.mp4',
    aspectRatio: '600 / 600',
    poster: '/showcase/viral-superstar.jpg',
    title: 'Superstar',
  },
  'jellyfish-airlines': {
    video: '/showcase/viral-jellyfish-airlines.mp4',
    aspectRatio: '720 / 406',
    poster: '/showcase/viral-jellyfish-airlines.jpg',
    title: 'Jellyfish Airlines',
  },
  'dandelion-ball': {
    video: '/showcase/viral-dandelion-ball.mp4',
    aspectRatio: '720 / 406',
    poster: '/showcase/viral-dandelion-ball.jpg',
    title: 'Dandelion Ball',
  },
  'sm-brand-new-day': {
    video: '/showcase/viral-sm-brand-new-day.mp4',
    aspectRatio: '720 / 406',
    poster: '/showcase/viral-sm-brand-new-day.jpg',
    title: 'SM: Brand New Day',
  },
  'who-was-that-business': {
    video: '/showcase/viral-who-was-that-business.mp4',
    aspectRatio: '720 / 540',
    poster: '/showcase/viral-who-was-that-business.jpg',
    title: 'Who was that? Business',
  },
  'scrapbook-collage': {
    video: '/showcase/viral-scrapbook-collage.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-scrapbook-collage.jpg',
    title: 'Scrapbook Collage',
  },
  'stop-world': {
    video: '/showcase/viral-stop-world.mp4',
    aspectRatio: '540 / 720',
    poster: '/showcase/viral-stop-world.jpg',
    title: 'Stop World',
  },
  'earth-zoom': {
    video: '/showcase/viral-earth-zoom.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-earth-zoom.jpg',
    title: 'Earth Zoom',
  },
  comic: {
    video: '/showcase/viral-comic.mp4',
    aspectRatio: '720 / 398',
    poster: '/showcase/viral-comic.jpg',
    title: 'Comic',
  },
  'wall-trick-or-skin': {
    video: '/showcase/viral-trick-or-skin.mp4',
    aspectRatio: '720 / 404',
    poster: '/showcase/viral-trick-or-skin.jpg',
    title: 'Trick or Skin',
  },
  'wall-the-wrong-one': {
    video: '/showcase/viral-the-wrong-one.mp4',
    aspectRatio: '720 / 406',
    poster: '/showcase/viral-the-wrong-one.jpg',
    title: 'The Wrong One',
  },
  'wall-pigeons': {
    video: '/showcase/viral-pigeons.mp4',
    aspectRatio: '1 / 1',
    poster: '/showcase/viral-pigeons.jpg',
    title: 'Pigeons',
  },
  'wall-mighty-fighter': {
    video: '/showcase/viral-mighty-fighter.mp4',
    aspectRatio: '406 / 720',
    poster: '/showcase/viral-mighty-fighter.jpg',
    title: 'Mighty Fighter',
  },
  'enchanted-forest-selfie': {
    video: '/showcase/viral-enchanted-forest-selfie.mp4', aspectRatio: '720 / 406',
    poster: '/showcase/viral-enchanted-forest-selfie.jpg', title: 'Enchanted Forest Selfie',
  },
  'pumpkin-lings': {
    video: '/showcase/viral-pumpkin-lings.mp4', aspectRatio: '406 / 720',
    poster: '/showcase/viral-pumpkin-lings.jpg', title: 'Pumpkin Lings',
  },
  'dont-blow-out-the-pumpkin': {
    video: '/showcase/viral-dont-blow-out-the-pumpkin.mp4', aspectRatio: '406 / 720',
    poster: '/showcase/viral-dont-blow-out-the-pumpkin.jpg', title: "Don't Blow Out the Pumpkin",
  },
  'rap-takeover': {
    video: '/showcase/viral-rap-takeover.mp4', aspectRatio: '406 / 720',
    poster: '/showcase/viral-rap-takeover.jpg', title: 'Rap Takeover',
  },
  'urban-broomstick-flight': {
    video: '/showcase/viral-urban-broomstick-flight.mp4', aspectRatio: '406 / 720',
    poster: '/showcase/viral-urban-broomstick-flight.jpg', title: 'Urban Broomstick Flight',
  },
  'hotel-window-watch': {
    video: '/showcase/viral-hotel-window-watch.mp4', aspectRatio: '406 / 720',
    poster: '/showcase/viral-hotel-window-watch.jpg', title: 'Hotel Window Watch',
  },
  'broomstick-flight': {
    video: '/showcase/viral-broomstick-flight.mp4', aspectRatio: '406 / 720',
    poster: '/showcase/viral-broomstick-flight.jpg', title: 'Broomstick Flight',
  },
  'money-flex': {
    video: '/showcase/viral-money-flex.mp4', aspectRatio: '406 / 720',
    poster: '/showcase/viral-money-flex.jpg', title: 'Money Flex',
  },
  'epic-slap-knockout': {
    video: '/showcase/viral-epic-slap-knockout.mp4', aspectRatio: '406 / 720',
    poster: '/showcase/viral-epic-slap-knockout.jpg', title: 'Epic Slap Knockout',
  },
  'wall-agamemnon': {
    video: '/showcase/viral-agamemnon.mp4', aspectRatio: '600 / 338',
    poster: '/showcase/viral-agamemnon.jpg', title: 'Agamemnon',
  },
  'wall-blue-depth': {
    video: '/showcase/viral-blue-depth.mp4', aspectRatio: '600 / 338',
    poster: '/showcase/viral-blue-depth.jpg', title: 'Blue Depth',
  },
  'wall-cyclope': {
    video: '/showcase/viral-cyclope.mp4', aspectRatio: '600 / 338',
    poster: '/showcase/viral-cyclope.jpg', title: 'Cyclope',
  },
  'wall-fairytale-castle': {
    video: '/showcase/viral-fairytale-castle.mp4', aspectRatio: '600 / 338',
    poster: '/showcase/viral-fairytale-castle.jpg', title: 'Fairytale Castle',
  },
  'wall-infinite-clones': {
    video: '/showcase/viral-infinite-clones.mp4', aspectRatio: '600 / 600',
    poster: '/showcase/viral-infinite-clones.jpg', title: 'Infinite Clones',
  },
  'wall-moonwalk': {
    video: '/showcase/viral-moonwalk.mp4', aspectRatio: '600 / 338',
    poster: '/showcase/viral-moonwalk.jpg', title: 'Moonwalk',
  },
  'wall-skatedog': {
    video: '/showcase/viral-skatedog.mp4', aspectRatio: '600 / 338',
    poster: '/showcase/viral-skatedog.jpg', title: 'Skatedog',
  },
  'wall-windows': {
    video: '/showcase/viral-windows.mp4', aspectRatio: '600 / 338',
    poster: '/showcase/viral-windows.jpg', title: 'Windows',
  },
  'city-trailer': {
    video: '/showcase/viral-city-trailer.mp4', aspectRatio: '720 / 1280',
    poster: '/showcase/viral-city-trailer.jpg', title: 'City Trailer',
  },
  'city-vlog': {
    video: '/showcase/viral-city-vlog.mp4', aspectRatio: '720 / 1280',
    poster: '/showcase/viral-city-vlog.jpg', title: 'City Vlog',
  },
  'floral-pool-portrait': {
    video: '/showcase/viral-floral-pool-portrait.mp4', aspectRatio: '720 / 1280',
    poster: '/showcase/viral-floral-pool-portrait.jpg', title: 'Floral Pool Portrait',
  },
  'paper-fragments': {
    video: '/showcase/viral-paper-fragments.mp4', aspectRatio: '1200 / 662',
    poster: '/showcase/viral-paper-fragments.jpg', title: 'Paper Fragments',
  },
  'ink-sprint': {
    video: '/showcase/viral-ink-sprint.mp4', aspectRatio: '1280 / 720',
    poster: '/showcase/viral-ink-sprint.jpg', title: 'Ink Sprint',
  },
  'motorcycle-double': {
    video: '/showcase/viral-motorcycle-double.mp4', aspectRatio: '3 / 4',
    poster: '/showcase/viral-motorcycle-double.jpg', title: 'Motorcycle Double',
  },
  'laundromat-monster': {
    video: '/showcase/viral-laundromat-monster.mp4', aspectRatio: '1280 / 720',
    poster: '/showcase/viral-laundromat-monster.jpg', title: 'Laundromat Monster',
  },
  'curtain-reveal': {
    video: '/showcase/viral-curtain-reveal.mp4', aspectRatio: '4 / 3',
    poster: '/showcase/viral-curtain-reveal.jpg', title: 'Curtain Reveal',
  },
  'wall-behind-the-lens': {
    video: '/showcase/viral-behind-the-lens.mp4', aspectRatio: '720 / 1280',
    poster: '/showcase/viral-behind-the-lens.jpg', title: 'Behind the Lens',
  },
  'wall-sticker-peel-reveal': {
    video: '/showcase/viral-sticker-peel-reveal.mp4', aspectRatio: '720 / 1280',
    poster: '/showcase/viral-sticker-peel-reveal.jpg', title: 'Sticker Peel Reveal',
  },
  'wall-dolphin-surf-ride': {
    video: '/showcase/viral-dolphin-surf-ride.mp4', aspectRatio: '1 / 1',
    poster: '/showcase/viral-dolphin-surf-ride.jpg', title: 'Dolphin Surf Ride',
  },
  'wall-event-character-swap': {
    video: '/showcase/viral-event-character-swap.mp4', aspectRatio: '720 / 1280',
    poster: '/showcase/viral-event-character-swap.jpg', title: 'Event Character Swap',
  },
  ...SHOWCASE_CLIP_EXPANSION_4,
  ...SHOWCASE_CLIP_EXPANSION_5,
  ...SHOWCASE_CLIP_EXPANSION_7,
  ...SHOWCASE_CLIP_EXPANSION_8,
  ...SHOWCASE_CLIP_EXPANSION_9,
  ...SHOWCASE_CLIP_EXPANSION_10,
  ...SHOWCASE_CLIP_EXPANSION_11,
  ...SHOWCASE_CLIP_EXPANSION_12,
  ...SHOWCASE_CLIP_EXPANSION_14,
  ...SYNTX_64_SHOWCASE_CLIPS,
  ...CATEGORY_FILL_SHOWCASE_CLIPS,
  ...HF_REPLACEMENTS_SHOWCASE_CLIPS,
  ...HF_PHOTO_30_SHOWCASE_CLIPS,
  ...HF_PHOTO_59_SHOWCASE_CLIPS,
  ...SYNTX_REPLACEMENTS_SHOWCASE_CLIPS,
  ...SEEDANCE_SOURCE_SHOWCASE_CLIPS,

  ...SHOWCASE_CLIP_EXPANSION_6,
  ...SYNTX_100_SHOWCASE_CLIPS,
};

// The ACE Step clip is also a landing feature preview, so it remains public
// after the unrelated Keyboard Duo template is removed. All other clips owned
// only by prompt-gap templates stay in the audit manifest above.
const INDEPENDENT_LANDING_CLIP_KEYS = new Set(['nano-banana-kie', 'ace-step', 'presets', 'model-video', 'model-image', 'model-audio']);
const BROKEN_TEMPLATE_ID_SET = new Set(BROKEN_TEMPLATE_IDS);
const isWithdrawnTemplate = template => !isPublishableSourcePromptTemplate(template.id)
  || BROKEN_TEMPLATE_ID_SET.has(publicTemplateId(template.id));
const REMOVED_TEMPLATE_ONLY_CLIP_KEYS = new Set(SOURCE_TEMPLATES
  .filter(isWithdrawnTemplate)
  .map(template => template.clipKey)
  .filter(key => !INDEPENDENT_LANDING_CLIP_KEYS.has(key)
    && !SOURCE_TEMPLATES.some(template => template.clipKey === key && !isWithdrawnTemplate(template))));
const REPLACED_HIGGSFIELD_CLIP_KEY_SET = new Set(REPLACED_HIGGSFIELD_CLIP_KEYS);
const PRESERVED_REPLACED_LANDING_CLIP_KEYS = new Set([
  'presets',
  'model-video', 'model-image', 'model-audio',
]);

// Former home page cards: kept in the audit manifest, no longer shown.
const RETIRED_LANDING_CLIP_KEYS = new Set(['wan-2.5-kie', 'kling-26']);

// Published file names carry no source-platform name (public/showcase was
// renamed to match); the clip records keep their original paths.
const publicMediaPath = (path) => (typeof path === 'string' ? path.replace(/-(?:higgs|syntx)-/, '-') : path);
export const SHOWCASE_CLIPS = Object.freeze(Object.fromEntries(
  Object.entries({ ...OWN_MODEL_CLIPS, ...AUDIT_SHOWCASE_CLIPS })
    .filter(([clipKey]) => !RETIRED_LANDING_CLIP_KEYS.has(clipKey))
    .filter(([clipKey]) => !REMOVED_TEMPLATE_ONLY_CLIP_KEYS.has(clipKey))
    .filter(([clipKey]) => !REPLACED_HIGGSFIELD_CLIP_KEY_SET.has(clipKey)
      || PRESERVED_REPLACED_LANDING_CLIP_KEYS.has(clipKey))
    .map(([clipKey, clip]) => [clipKey, { ...clip, video: publicMediaPath(clip.video), poster: publicMediaPath(clip.poster) }]),
));

// Give each public placement its own clip, including templates also on /presets.
// Only retained published wall owners belong in the public placement map.
export const WALL_SHOWCASE_KEYS = Object.freeze(Object.fromEntries(Object.entries({
  'a-moment-between-strangers': 'wall-warm-portrait',
  'the-last-stagecoach': 'wall-film-portrait',
  'trick-or-skin': 'wall-trick-or-skin',
  'the-wrong-one': 'wall-the-wrong-one',
  'event-character-swap': 'wall-event-character-swap',
  ...HIGGSFIELD_90_WALL_SHOWCASE_KEYS,
}).filter(([id]) => !BROKEN_TEMPLATE_ID_SET.has(id))));

export const MODEL_SHOWCASE_KEYS = {
  video: 'model-video',
  image: 'model-image',
  audio: 'model-audio',
};

// Five-second previews are lazily loaded. Keep enough room for a clean,
// source-resolution encode instead of forcing detailed footage below 2 MB.
export const MAX_CLIP_BYTES = 6 * 1024 * 1024;

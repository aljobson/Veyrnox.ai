// Canvas V2 preloaded example "Forest Relay" (CANVAS-V2-DESIGN §6). Plain ESM shared with the app (apps/mobile).
// Original Veyrnox art direction only. Titles are i18n keys; the caller resolves them, so this file holds no UI copy.
//
// ASSET STATUS: the media below are candidate /showcase/ files the Designer listed for internal preview testing.
// None is verified as this courier, either location or the finished film, and their Veyrnox provenance is not yet
// owner-confirmed (CANVAS-V2-ARCHITECTURE §6.4). FOREST_RELAY_MEDIA_CLEARED stays false until Paul records the owner's
// confirmation; the example is reachable only while CANVAS_V2_ENABLED is on, and that flag ships off.
import { emptyCanvasV2, parseCanvasV2 } from './canvasV2Graph.mjs';

export const FOREST_RELAY_MEDIA_CLEARED = false;
export const FOREST_RELAY_VERSION = 1;

export const FOREST_RELAY_MEDIA = Object.freeze({
  characterSheet: Object.freeze({ kind: 'image', staticSrc: '/showcase/creator-community-midnight-forest-run.jpg' }),
  sceneA: Object.freeze({ kind: 'image', staticSrc: '/showcase/creator-alien-forest-flight.jpg' }),
  sceneB: Object.freeze({ kind: 'image', staticSrc: '/showcase/creator-community-forest-umbrella-shift.jpg' }),
  film: Object.freeze({ kind: 'video', staticSrc: '/showcase/creator-community-midnight-forest-run.mp4', poster: '/showcase/creator-community-midnight-forest-run.jpg' }),
});

/** Every /showcase/ path a saved canvas may point at. Anything else is dropped when a canvas loads. */
export const CANVAS_V2_EXAMPLE_ASSETS = Object.freeze([...new Set(Object.values(FOREST_RELAY_MEDIA).flatMap(media => [media.staticSrc, media.poster].filter(Boolean)))]);

/** i18n keys for the four node titles and the example badge. */
export const FOREST_RELAY_KEYS = Object.freeze({
  title: 'app.canvasV2.example.title',
  badge: 'app.canvasV2.example.badge',
  characterSheet: 'app.canvasV2.example.characterSheet',
  sceneA: 'app.canvasV2.example.sceneA',
  sceneB: 'app.canvasV2.example.sceneB',
  film: 'app.canvasV2.example.film',
});

// Art direction and the editable film prompt, as written by the Designer (CANVAS-V2-DESIGN §6). These are model
// prompts, kept in English like the rest of the prompt library; the node titles around them are translated.
export const FOREST_RELAY_PROMPTS = Object.freeze({
  characterSheet: 'Wide studio plate of an adult forest courier in indigo oilcloth, copper knee brace on left leg, translucent seed case, front/profile/back and hand detail.',
  sceneA: 'Wide fern tunnel at dusk, courier entering left, amber spores marking a broken timber path.',
  sceneB: 'Open rain basin, suspended reed bridge, courier left of a dark seed cradle, same costume.',
  film: [
    'Core task · Create a 30-second chase through a rain forest built from cut paper and translucent ink. A courier must restart a fading grove before the last light goes out.',
    'Materials · @01 fixes the courier and case. @02 sets the fern path. @03 fixes the bridge and cradle.',
    'Plot outline',
    '00–05 s · Start low beside the left knee. The case pulses twice. The courier breaks into a run.',
    '05–10 s · Track right under the ferns. A plank snaps behind the trailing foot.',
    '10–15 s · Overhead view. Jump the break, catch a reed and swing across the basin.',
    '15–20 s · Match the landing on the bridge. Water rises through the weave.',
    '20–25 s · Push in on both hands twisting the case open. Drop the seed into the cradle.',
    '25–30 s · Pull wide as concentric amber lights cross the grove. Hold the last frame for one second.',
    'Audio style · Original brushed percussion, wet footsteps, silence during the jump, one soft chord at the bloom. No dialogue.',
    'Camera and continuity · Keep movement left to right until landing. Preserve the brace side, case size and indigo silhouette. No lettering, logos, extra limbs or camera shake.',
  ].join('\n'),
});

/**
 * The Forest Relay board: 01 Character Sheet → 02 Scene A and 03 Scene B → 04 multi-shot video. `titles` maps the
 * FOREST_RELAY_KEYS names to translated text. Loading it never calls the network and never spends credits.
 */
export function forestRelayExample(titles = {}, now = Date.now()) {
  const node = (id, type, key, x, y, extra = {}) => ({ id, type, title: titles[key] || '', body: FOREST_RELAY_PROMPTS[key], x, y, media: FOREST_RELAY_MEDIA[key], ...extra });
  const draft = {
    ...emptyCanvasV2('example', now),
    title: titles.title || '',
    nodes: [
      node('character-sheet', 'image', 'characterSheet', 0, 128),
      node('scene-a', 'image', 'sceneA', 384, 0),
      node('scene-b', 'image', 'sceneB', 384, 256),
      node('multi-shot-film', 'video', 'film', 768, 128, { settings: { aspect: '16:9', duration: 30, audio: true } }),
    ],
    edges: [
      { id: 'edge-1', from: 'character-sheet', to: 'scene-a' },
      { id: 'edge-2', from: 'character-sheet', to: 'scene-b' },
      { id: 'edge-3', from: 'character-sheet', to: 'multi-shot-film' },
      { id: 'edge-4', from: 'scene-a', to: 'multi-shot-film' },
      { id: 'edge-5', from: 'scene-b', to: 'multi-shot-film' },
    ],
  };
  return parseCanvasV2(draft, { allowList: CANVAS_V2_EXAMPLE_ASSETS, now });
}

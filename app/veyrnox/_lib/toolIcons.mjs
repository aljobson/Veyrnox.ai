// Veyrnox Tools icon specification (revision 2):
// 24 x 24 master, 1.75-unit stroke, rounded joins and caps, transparent interior.
// Displayed at 28 CSS px on web (2.04 stroke), 20 CSS px in compact sidebar (1.46 stroke).
// Original open line drawings; never mirror playback, waveform, or instrument shapes in RTL.

import { CREATIVE_FEATURES, translatedCreativeFeature } from './creativeFeatures.js';
import { STUDIO_DESTINATIONS } from './studioNavigation.js';
import { DIRECT_TOOLS, GUIDED_TOOLS, TOOL_TASKS, guidedTools, toolGroups } from './tools.js';

export const TOOL_ICON_VIEWBOX = '0 0 24 24';
export const TOOL_ICON_STROKE_WIDTH = 1.75;
export const TOOL_ICON_DISPLAY_PX = 28;
export const TOOL_ICON_COMPACT_PX = 20;

// The nine web menu entries in exact specification order.
export const WEB_MENU_TOOL_KEYS = Object.freeze([
  'create',
  'canvas',
  'tools',
  'features',
  'audio',
  'smartCut',
  'editor',
  'publish',
  'cinema',
]);

export const WEB_MENU_TOOL_KEY_SET = new Set(WEB_MENU_TOOL_KEYS);

// Original 24x24 open line drawings (paths only, all rendered with fill="none",
// stroke="currentColor", strokeWidth="1.75", strokeLinecap="round", strokeLinejoin="round").
export const TOOL_ICONS = Object.freeze({
  // --- Tools menu (9 web + beats for parity) ---
  // Open frame with a plus in the corner
  create: Object.freeze([
    'M13 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7',
    'M18 3v6',
    'M15 6h6',
  ]),
  // Two connected artboards
  canvas: Object.freeze([
    'M3 6.5A1.5 1.5 0 0 1 4.5 5h5A1.5 1.5 0 0 1 11 6.5v6A1.5 1.5 0 0 1 9.5 14h-5A1.5 1.5 0 0 1 3 12.5z',
    'M13 11.5a1.5 1.5 0 0 1 1.5-1.5h5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-5a1.5 1.5 0 0 1-1.5-1.5z',
    'M11 9.5h2',
  ]),
  // Handled case with centre latch
  tools: Object.freeze([
    'M4 8.5A2 2 0 0 1 6 6.5h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z',
    'M9 6.5V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v1.5',
    'M4 12.5h6',
    'M14 12.5h6',
    'M10 11.25h4v2.5h-4z',
  ]),
  // Brush with a single glint
  features: Object.freeze([
    'M14.5 5.5 18.5 9.5 10 18l-4.5 1.25L6.75 14.75z',
    'M12.5 7.5 16.5 11.5',
    'M6 3.5v3',
    'M4.5 5h3',
  ]),
  // Headphones with short ear pads
  audio: Object.freeze([
    'M4.5 14v-2a7.5 7.5 0 0 1 15 0v2',
    'M4.5 14h1.75a1.75 1.75 0 0 1 1.75 1.75v2a1.75 1.75 0 0 1-1.75 1.75H5.5a1 1 0 0 1-1-1z',
    'M19.5 14h-1.75a1.75 1.75 0 0 0-1.75 1.75v2a1.75 1.75 0 0 0 1.75 1.75h.75a1 1 0 0 0 1-1z',
  ]),
  // Three vertical mixer faders
  beats: Object.freeze([
    'M6 4v5',
    'M6 13v7',
    'M4.5 9h3v4h-3z',
    'M12 4v10',
    'M12 18v2',
    'M10.5 14h3v4h-3z',
    'M18 4v3',
    'M18 11v9',
    'M16.5 7h3v4h-3z',
  ]),
  // Waveform split by a diagonal cut
  smartCut: Object.freeze([
    'M4 10v4',
    'M7.5 7v10',
    'M11 5.5v4.5',
    'M13 14v4.5',
    'M16.5 7v10',
    'M20 10v4',
    'M9 19 15 5',
  ]),
  // Timeline tracks and playhead
  editor: Object.freeze([
    'M3.5 9.5h6.5',
    'M14 9.5h6.5',
    'M3.5 14.5h17',
    'M3.5 18.5h11',
    'M12 4v16',
    'M10 4h4l-2 2.5z',
  ]),
  // Upward arrow leaving a tray
  publish: Object.freeze([
    'M12 15V4.5',
    'M8.25 8.25 12 4.5l3.75 3.75',
    'M4.5 14.5v3A2 2 0 0 0 6.5 19.5h11a2 2 0 0 0 2-2v-3',
  ]),
  // Play triangle with broadcast arcs
  cinema: Object.freeze([
    'M6 7.5 13 12l-7 4.5z',
    'M16.25 9.25a4.5 4.5 0 0 1 0 5.5',
    'M18.75 6.75a8 8 0 0 1 0 10.5',
  ]),

  // --- Tools directory (15 keys) ---
  // Portrait inside viewfinder corners
  'professional-headshot': Object.freeze([
    'M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8',
    'M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8',
    'M4 16v2.5A1.5 1.5 0 0 0 5.5 20H8',
    'M16 20h2.5a1.5 1.5 0 0 0 1.5-1.5V16',
    'M12 11.25a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    'M8 17.25a4 4 0 0 1 8 0',
  ]),
  // Two offset landscape cards
  'background-changer': Object.freeze([
    'M4 8.5A1.5 1.5 0 0 1 5.5 7h9A1.5 1.5 0 0 1 16 8.5v7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 15.5z',
    'M5 14.5 8.25 11.5l2.5 2.25 1.75-1.5L15 14.5',
    'M8.5 7V5.5A1.5 1.5 0 0 1 10 4h8.5A1.5 1.5 0 0 1 20 5.5v7a1.5 1.5 0 0 1-1.5 1.5H16',
  ]),
  // Ink drop divided into two tones
  'image-colorizer': Object.freeze([
    'M12 3.5C9.2 7.2 6.5 10.6 6.5 14a5.5 5.5 0 1 0 11 0c0-3.4-2.7-6.8-5.5-10.5z',
    'M12 4v15.5',
    'M12 11l3.5 3.5',
    'M12 15l2.75 2.75',
  ]),
  // Tilted eraser over a baseline
  'owned-overlay-cleanup': Object.freeze([
    'M4 19.5h16',
    'M7.5 16.5 14.25 9.75a2 2 0 0 1 2.83 0l2.17 2.17a2 2 0 0 1 0 2.83L14.5 19.5h-4l-3-3z',
    'M11.5 12.5 15.5 16.5',
  ]),
  // Antenna and rounded mascot face
  'ai-character': Object.freeze([
    'M12 4.5V7.5',
    'M12 4.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
    'M5.5 10.5a3 3 0 0 1 3-3h7a3 3 0 0 1 3 3v5.5a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3z',
    'M9.5 12.75h.01',
    'M14.5 12.75h.01',
    'M9.75 15.75c.7.6 1.5.9 2.25.9s1.55-.3 2.25-.9',
  ]),
  // Landscape with three speed trails
  'image-motion': Object.freeze([
    'M9.5 6.5A1.5 1.5 0 0 1 11 5h8a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 19 19h-8a1.5 1.5 0 0 1-1.5-1.5z',
    'M10.5 15.5 13.5 12l2.5 2.5 1.75-1.75L19.5 15.5',
    'M3.5 8.5h3.5',
    'M2.5 12h4.5',
    'M4 15.5h3',
  ]),
  // Playback frame with a glint
  'video-enhancer': Object.freeze([
    'M4 7.5A2 2 0 0 1 6 5.5h8.5',
    'M20 11v5.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9',
    'M10 10l4 2.25-4 2.25z',
    'M18.5 3.5v4',
    'M16.5 5.5h4',
  ]),
  // Small square and rising arrow
  upscale: Object.freeze([
    'M4.5 13.5h6v6h-6z',
    'M13.5 10.5 19.5 4.5',
    'M15 4.5h4.5V9',
    'M4.5 9.5V6a1.5 1.5 0 0 1 1.5-1.5h4',
    'M14.5 19.5H18a1.5 1.5 0 0 0 1.5-1.5v-4',
  ]),
  // Solid subject with broken boundary
  background: Object.freeze([
    'M4 7V5.5A1.5 1.5 0 0 1 5.5 4H7',
    'M11 4h2',
    'M17 4h1.5A1.5 1.5 0 0 1 20 5.5V7',
    'M4 11v2',
    'M20 11v2',
    'M4 17v1.5A1.5 1.5 0 0 0 5.5 20H7',
    'M11 20h2',
    'M17 20h1.5a1.5 1.5 0 0 0 1.5-1.5V17',
    'M12 11a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5z',
    'M8.5 16.5a3.5 3.5 0 0 1 7 0z',
  ]),
  // Central frame and opposing arrows
  expand: Object.freeze([
    'M8.5 8.5h7v7h-7z',
    'M4 4l3.5 3.5',
    'M4 7.5V4h3.5',
    'M20 4l-3.5 3.5',
    'M16.5 4H20v3.5',
    'M4 20l3.5-3.5',
    'M4 16.5V20h3.5',
    'M20 20l-3.5-3.5',
    'M16.5 20H20v-3.5',
  ]),
  // Speech bubble with text cursor
  edit: Object.freeze([
    'M5 5.5A2 2 0 0 1 7 3.5h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6l-4 3.5v-3.5H7a2 2 0 0 1-2-2z',
    'M12 7v5',
    'M10.5 7h3',
    'M10.5 12h3',
  ]),
  // Signal splitting into two tracks
  'audio-separation': Object.freeze([
    'M3.5 12h4.5',
    'M8 12c2.2 0 2.5-4.5 5-4.5h7.5',
    'M8 12c2.2 0 2.5 4.5 5 4.5h7.5',
    'M16 5.5v4',
    'M18.5 6.5v2',
    'M16 14.5v4',
    'M18.5 15.5v2',
  ]),
  // Playback frame emitting sound
  'video-sound': Object.freeze([
    'M3.5 7.5A1.5 1.5 0 0 1 5 6h8.5A1.5 1.5 0 0 1 15 7.5v9a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z',
    'M8 9.75 11.75 12 8 14.25z',
    'M18 9.5a3.75 3.75 0 0 1 0 5',
    'M20.25 7.5a6.5 6.5 0 0 1 0 9',
  ]),
  // Play frame with outward arrow
  'video-upscale': Object.freeze([
    'M4 10.5v7A1.5 1.5 0 0 0 5.5 19h10a1.5 1.5 0 0 0 1.5-1.5V14',
    'M4 10.5A1.5 1.5 0 0 1 5.5 9H11',
    'M8.5 12l3.5 2-3.5 2z',
    'M14.5 9.5 20 4',
    'M16 4h4v4',
  ]),
  // Three squares and a plus (More tools / fallback)
  other: Object.freeze([
    'M4.5 4.5h5.5v5.5H4.5z',
    'M14 4.5h5.5v5.5H14z',
    'M4.5 14h5.5v5.5H4.5z',
    'M16.75 14v5.5',
    'M14 16.75h5.5',
  ]),

  // --- Related Creative tools & Audio workflows (15 keys) ---
  // Profile inside a hexagon
  'ai-avatar-generator': Object.freeze([
    'M12 3.5 19.25 7.75v8.5L12 20.5 4.75 16.25v-8.5z',
    'M12 11.5a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5z',
    'M8.25 16.5a3.75 3.75 0 0 1 7.5 0',
  ]),
  // Profile with two speech arcs
  'talking-avatar': Object.freeze([
    'M9.5 10.5a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5z',
    'M4.5 18.5a5 5 0 0 1 10 0',
    'M16.25 8.5a3.5 3.5 0 0 1 0 5',
    'M18.75 6.5a6.5 6.5 0 0 1 0 9',
  ]),
  // Standing figure between crop marks
  'ai-human-generator': Object.freeze([
    'M4 7.5V5.5A1.5 1.5 0 0 1 5.5 4h2',
    'M16.5 4h2A1.5 1.5 0 0 1 20 5.5v2',
    'M4 16.5v2A1.5 1.5 0 0 0 5.5 20h2',
    'M16.5 20h2a1.5 1.5 0 0 0 1.5-1.5v-2',
    'M12 8.25a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5z',
    'M9.5 11h5l-1 4.5h-3z',
    'M10.75 15.5V19',
    'M13.25 15.5V19',
  ]),
  // Portrait with a small star
  'ai-influencer-generator': Object.freeze([
    'M10.5 11.25a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5z',
    'M5 19a5.5 5.5 0 0 1 11 0',
    'M18 4.5v3.5',
    'M16.25 6.25h3.5',
  ]),
  // Text lines turning into sound bars
  'text-to-speech': Object.freeze([
    'M4 7.5h6.5',
    'M4 12h5.5',
    'M4 16.5h6.5',
    'M14 9.5v5',
    'M17 6.5v11',
    'M20 10v4',
  ]),
  // Portrait frame with a speech tail
  'ai-talking-photo-generator': Object.freeze([
    'M5 5.5A1.5 1.5 0 0 1 6.5 4h11A1.5 1.5 0 0 1 19 5.5v10a1.5 1.5 0 0 1-1.5 1.5h-6l-3.5 3v-3H6.5A1.5 1.5 0 0 1 5 15.5z',
    'M12 10.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M8.5 15a3.5 3.5 0 0 1 7 0',
  ]),
  // Portrait frame with a note
  'singing-photo': Object.freeze([
    'M4.5 6.5A1.5 1.5 0 0 1 6 5h8a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 14 19H6a1.5 1.5 0 0 1-1.5-1.5z',
    'M10 11.25a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M7 16.5a3 3 0 0 1 6 0',
    'M18 14.5V6.5l2.5-.75',
    'M18 14.5a1.5 1.5 0 1 1-1.5-1.5',
  ]),
  // Two facing speech profiles
  'avatar-dialogue': Object.freeze([
    'M7.5 11.25a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5z',
    'M4 18a3.5 3.5 0 0 1 7 0',
    'M16.5 11.25a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5z',
    'M13 18a3.5 3.5 0 0 1 7 0',
    'M10.5 5.5h3',
  ]),
  // Comic speech burst with eyes
  'talking-cartoon': Object.freeze([
    'M12 4c4.5 0 8 2.9 8 6.75 0 3.7-3.3 6.5-7.5 6.75L8.5 20l.75-3.25C6.1 15.7 4 13.4 4 10.75 4 6.9 7.5 4 12 4z',
    'M9.5 10.25v1.5',
    'M14.5 10.25v1.5',
    'M9.5 13.75c.8.7 1.65 1 2.5 1s1.7-.3 2.5-1',
  ]),
  // Cat ears with a speech tail
  'talking-animals': Object.freeze([
    'M6 9.5 5.5 4.5l4 2.5h5l4-2.5-.5 5c1 1.2 1.5 2.5 1.5 4 0 3.2-2.7 5.5-6.5 5.5h-1.5L8 21l.5-2.5C6 17.8 4.5 15.8 4.5 13.5c0-1.5.5-2.8 1.5-4z',
    'M9.5 12.25h.01',
    'M14.5 12.25h.01',
    'M11 14.5h2',
  ]),
  // Single curl above a microphone
  'ai-baby-podcast': Object.freeze([
    'M12 5.5c.8-1.5 2.5-1.5 2.5 0s-1.5 1.75-2.5 1.75',
    'M9.5 9.75a2.5 2.5 0 0 1 5 0v3.5a2.5 2.5 0 0 1-5 0z',
    'M7 13.25a5 5 0 0 0 10 0',
    'M12 18.25V20.5',
    'M9.5 20.5h5',
  ]),
  // Offset cards with a megaphone
  'ai-ad-clone': Object.freeze([
    'M4 7.5A1.5 1.5 0 0 1 5.5 6h7a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 12.5 18h-7A1.5 1.5 0 0 1 4 16.5z',
    'M14 11.5 19.5 9v6L14 12.5',
    'M15.5 13.25 16.5 17',
    'M7.5 6V4.5A1.5 1.5 0 0 1 9 3h6.5A1.5 1.5 0 0 1 17 4.5v2',
  ]),
  // Presenter holding a box
  'product-avatar': Object.freeze([
    'M9 8.5a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5z',
    'M4.5 17.5a4.5 4.5 0 0 1 7.25-3.55',
    'M12.5 12h7v7h-7z',
    'M12.5 15.25h7',
    'M16 12v3.25',
  ]),
  // Box with a play triangle
  'product-video-generator': Object.freeze([
    'M4.5 7.5 12 4l7.5 3.5v9L12 20l-7.5-3.5z',
    'M4.5 7.5 12 11l7.5-3.5',
    'M10.5 12.5 14.5 14.75 10.5 17z',
  ]),
  // Box inside framing corners
  'product-image-generator': Object.freeze([
    'M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8',
    'M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8',
    'M4 16v2.5A1.5 1.5 0 0 0 5.5 20H8',
    'M16 20h2.5a1.5 1.5 0 0 0 1.5-1.5V16',
    'M8.5 9.25 12 7.5l3.5 1.75v5.5L12 16.5l-3.5-1.75z',
    'M8.5 9.25 12 11l3.5-1.75',
    'M12 11v5.5',
  ]),

  // --- Unavailable route illustrations (never active in discovery) ---
  // Crossed mic
  'ai-voice-cloning': Object.freeze([
    'M9.5 7a2.5 2.5 0 0 1 5 0v4.5a2.5 2.5 0 0 1-5 0z',
    'M7 11.5a5 5 0 0 0 10 0',
    'M12 16.5V20',
    'M4.5 4.5 19.5 19.5',
  ]),
  // Lips with a pause mark
  'lip-sync': Object.freeze([
    'M4 12c2.2-2.75 5-3.5 8-1.75 3-1.75 5.8-1 8 1.75-2.2 2.75-5 3.5-8 3.5S6.2 14.75 4 12z',
    'M10.5 10.5v3',
    'M13.5 10.5v3',
  ]),
  // Paused film frame
  'video-dubbing': Object.freeze([
    'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z',
    'M10.25 9.5v5',
    'M13.75 9.5v5',
  ]),
});

export function toolIconForKey(key) {
  return TOOL_ICONS[key] || TOOL_ICONS.other;
}

// Section order and membership from TOOLS-ICONS.md (revision 2).
export const ALL_TOOLS_SECTION_DEFS = Object.freeze([
  Object.freeze({
    id: 'generative-ai',
    titleKey: 'tools.section.generativeAi',
    title: 'Generative AI',
    keys: Object.freeze(['create', 'canvas', 'features', 'ai-character']),
  }),
  Object.freeze({
    id: 'video-editing',
    titleKey: 'tools.section.videoEditing',
    title: 'Video editing',
    keys: Object.freeze(['smartCut', 'editor', 'image-motion', 'video-enhancer', 'video-upscale', 'video-sound']),
  }),
  Object.freeze({
    id: 'photo-editing',
    titleKey: 'tools.section.photoEditing',
    title: 'Photo editing',
    keys: Object.freeze(['edit', 'background', 'background-changer', 'expand', 'upscale', 'image-colorizer', 'professional-headshot', 'owned-overlay-cleanup']),
  }),
  Object.freeze({
    id: 'music-audio',
    titleKey: 'tools.section.musicAudio',
    title: 'Music and audio',
    keys: Object.freeze(['audio', 'beats', 'text-to-speech', 'audio-separation']),
  }),
  Object.freeze({
    id: 'avatars-performance',
    titleKey: 'tools.section.avatarsPerformance',
    title: 'Avatars and performance',
    keys: Object.freeze([
      'ai-avatar-generator',
      'ai-human-generator',
      'ai-influencer-generator',
      'talking-avatar',
      'avatar-dialogue',
      'ai-talking-photo-generator',
      'singing-photo',
      'talking-cartoon',
      'talking-animals',
      'ai-baby-podcast',
    ]),
  }),
  Object.freeze({
    id: 'products-ads',
    titleKey: 'tools.section.productsAds',
    title: 'Products and ads',
    keys: Object.freeze(['product-image-generator', 'product-video-generator', 'product-avatar', 'ai-ad-clone']),
  }),
  Object.freeze({
    id: 'publishing-streaming',
    titleKey: 'tools.section.publishingStreaming',
    title: 'Publishing and streaming',
    keys: Object.freeze(['publish', 'cinema']),
  }),
  Object.freeze({
    id: 'file-tools',
    titleKey: 'tools.section.fileTools',
    title: 'File tools',
    keys: Object.freeze(['tools', 'other']),
  }),
]);

const TASK_SOURCE = Object.freeze({
  upscale: 'image',
  background: 'image',
  expand: 'image',
  edit: 'image',
  'audio-separation': 'audio',
  'video-sound': 'video',
  'video-upscale': 'video',
  other: 'image',
});

function localizeLabel(labelKey, t) {
  if (!t) return labelKey;
  if (labelKey.startsWith('label.')) return t.label ? t.label(labelKey.slice(6)) : t(labelKey);
  return t(labelKey);
}

function sayOr(t, key, fallback) {
  if (!t) return fallback;
  const value = t.messages?.[key] ?? (typeof t === 'function' ? t(key) : null);
  return value && value !== key ? value : fallback;
}

/**
 * Resolve the web All tools grouped view sections in exact TOOLS-ICONS.md revision 2 order.
 * - Respects Editor and Publish flags and sharedNav aliases.
 * - Keeps blocked features (AI Voice Cloning, AI Lip Sync, Video Dubbing) out of discovery.
 * - Avoids loops: omit `tools` when `includeToolsLauncher` is false (e.g. on /app/tools).
 * - Shows `other` (More tools) only when uncategorised live models exist in `models`.
 * - Collapses empty sections without reordering.
 */
export function buildAllToolsSections({
  t,
  flags = {},
  sharedNav = false,
  models = null,
  includeToolsLauncher = true,
} = {}) {
  const navByKey = new Map();
  for (const dest of STUDIO_DESTINATIONS) {
    if (!dest.key || dest.nav === false) continue;
    if (dest.flag && !flags[dest.flag]) continue;
    if (!navByKey.has(dest.key)) navByKey.set(dest.key, dest);
  }

  const featureBySlug = new Map();
  for (const feat of CREATIVE_FEATURES) {
    if (feat.blocked) continue;
    featureBySlug.set(feat.slug, t ? translatedCreativeFeature(feat, t) : feat);
  }

  const directById = new Map(DIRECT_TOOLS.map((item) => [item.id, item]));
  const guidedById = new Map(GUIDED_TOOLS.map((item) => [item.id, item]));
  const taskByKey = new Map(TOOL_TASKS.map((item) => [item.key, item]));

  const hasLiveModels = Array.isArray(models) && models.length > 0;
  const liveGuided = hasLiveModels ? new Map(guidedTools(models).map((item) => [item.id, item])) : null;
  const liveGroups = hasLiveModels ? new Map(toolGroups(models).map((item) => [item.key, item])) : null;

  const resolveEntry = (key) => {
    // Avoid loops: when rendered inside /app/tools, Tools is the launcher outside the grid.
    if (key === 'tools' && !includeToolsLauncher) return null;

    // Studio destinations (web menu entries).
    if (navByKey.has(key)) {
      const dest = navByKey.get(key);
      let labelKey = dest.labelKey;
      if (sharedNav && key === 'audio') labelKey = 'app.audio.music.title';
      if (sharedNav && key === 'editor') labelKey = 'app.nav.editor';
      return {
        key,
        icon: key,
        label: localizeLabel(labelKey, t),
        href: dest.href,
      };
    }

    // Music Studio (web route /app/music).
    if (key === 'beats') {
      return {
        key: 'beats',
        icon: 'beats',
        label: sayOr(t, 'app.audio.music.studioTitle', 'Music Studio'),
        href: '/app/music',
      };
    }

    // Direct tools (ai-character, image-motion, video-enhancer).
    if (directById.has(key)) {
      const item = directById.get(key);
      if (key === 'video-enhancer' && flags.editor === false) return null;
      return {
        key,
        icon: key,
        label: sayOr(t, item.titleKey, key),
        href: item.href,
      };
    }

    // Guided photo/edit tools (professional-headshot, background-changer, image-colorizer, owned-overlay-cleanup).
    if (guidedById.has(key)) {
      const item = guidedById.get(key);
      const liveItem = liveGuided?.get(key);
      if (hasLiveModels && !liveItem) return null;
      return {
        key,
        icon: key,
        label: sayOr(t, item.titleKey, key),
        href: liveItem?.href || `/app/tools?source=image`,
      };
    }

    // File tasks (upscale, background, expand, edit, audio-separation, video-sound, video-upscale).
    if (taskByKey.has(key)) {
      const task = taskByKey.get(key);
      const liveGroup = liveGroups?.get(key);
      if (hasLiveModels && !liveGroup) return null;
      const firstModel = liveGroup?.tools?.[0];
      const href = firstModel
        ? `/app/create?model=${encodeURIComponent(firstModel.id)}`
        : `/app/tools?source=${TASK_SOURCE[key] || 'image'}`;
      return {
        key,
        icon: key,
        label: sayOr(t, `tools.t.${key}.label`, task.label),
        href,
      };
    }

    // Fallback: More tools appears ONLY when uncategorised live models exist.
    if (key === 'other') {
      const liveOther = liveGroups?.get('other');
      if (!liveOther || liveOther.tools.length === 0) return null;
      return {
        key: 'other',
        icon: 'other',
        label: sayOr(t, 'tools.t.other.label', 'More tools'),
        href: '/app/tools?source=image',
      };
    }

    // Related Creative tools & Audio workflows (never blocked items).
    if (featureBySlug.has(key)) {
      const feat = featureBySlug.get(key);
      const href = key === 'text-to-speech' ? '/app/text-to-speech' : `/app/features/${feat.slug}`;
      return {
        key,
        icon: key,
        label: feat.title,
        href,
      };
    }

    return null;
  };

  return ALL_TOOLS_SECTION_DEFS
    .map((section) => ({
      id: section.id,
      titleKey: section.titleKey,
      title: sayOr(t, section.titleKey, section.title),
      items: section.keys.map(resolveEntry).filter(Boolean),
    }))
    .filter((section) => section.items.length > 0);
}

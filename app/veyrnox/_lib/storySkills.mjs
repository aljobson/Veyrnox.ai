import { motionTemplates, startMotion } from './motionTemplates.mjs';

export const storySkills = [
  {
    "id": "kids",
    "name": "Children's story",
    "sample": "A shy hedgehog must return a lost brass key to the lighthouse before the evening tide",
    "treatment": "Storybook framing at low eye level, soft rounded shapes, warm daylight, gentle pacing with clear readable beats like turning pages",
    "shots": [
      "Wide static shot as the hero wakes in a cozy nook, morning light spilling across the floor",
      "Slow push-in at eye level while the hero spots a curious clue and tilts their head",
      "Gentle tracking shot follows the hedgehog up the grassy path to the lighthouse",
      "The hedgehog returns the brass key and the lighthouse shines over the ebbing tide"
    ],
    "mode": "drawnFrame"
  },
  {
    "id": "anime",
    "name": "Anime",
    "sample": "A courier racing a storm must deliver a cracked paper lantern to a mountain shrine by midnight",
    "treatment": "Cel-shaded linework, vivid skies, dramatic held poses then explosive motion bursts, speed lines and wind-swept detail",
    "shots": [
      "Low-angle hold on the hero against towering clouds, hair and cloth whipping in the wind",
      "Extreme close-up on the hero's eyes snapping open, lightning reflected in the irises",
      "Fast dolly beside the courier running up the shrine steps, cradling the lantern against the wind",
      "A sweeping crane rise follows the courier lighting the repaired lantern under the shrine roof"
    ],
    "mode": "drawnFrame"
  },
  {
    "id": "fruit",
    "name": "Fruit story",
    "sample": "A lemon wedge rolls across a busy kitchen counter to rescue a lost silver teaspoon",
    "treatment": "Macro tabletop scale with shallow focus, glossy juicy textures, kitchen props as giant landscapes, playful bouncy timing",
    "shots": [
      "Macro close-up of the hero glistening with dew droplets on a wooden cutting board at dawn",
      "Low tabletop tracking shot as the hero rolls past towering jars and a giant spoon",
      "Slow-motion splash as the hero tumbles into a bowl of water, droplets crowning upward",
      "Overhead view as the lemon rolls the teaspoon out of the water and onto a folded napkin"
    ],
    "mode": "dimensionalFrame"
  },
  {
    "id": "stick",
    "name": "Stick figures",
    "sample": "Two rival kite builders race to launch a patched red kite before the wind dies",
    "treatment": "Bold black line drawings on off-white paper, flat side-on staging, snappy comedic timing, hand-drawn boil and doodled effects",
    "shots": [
      "Flat side view of the hero striding across a blank page as the ground line draws itself ahead",
      "Quick zoom on the hero freezing mid-step as a hand-drawn question mark pops overhead",
      "Split-panel gag as the hero trips, tumbles and bounces in three snappy doodle frames",
      "Both rivals hold the same line as the red kite lifts the corner of the page into the sky"
    ],
    "mode": "drawnFrame"
  },
  {
    "id": "cinema",
    "name": "Cinematic 3D",
    "sample": "A salvage pilot recovers a humming bronze compass from a sunken sky-ship in a desert canyon",
    "treatment": "Photoreal 3D render, anamorphic lens highlights, volumetric light and haze, physically based materials, slow deliberate camera moves",
    "shots": [
      "Anamorphic wide of the hero silhouetted on a ridge, volumetric dust drifting through low sun",
      "Slow orbit around the hero as rim light catches fine surface detail and texture",
      "Rack focus from drifting embers in the foreground to the hero turning toward a distant rumble",
      "Pull back from the recovered compass in the pilot's hand to the whole buried sky-ship"
    ],
    "mode": "dimensionalFrame"
  },
  {
    "id": "cartoon",
    "name": "Cartoon",
    "sample": "A clumsy raccoon chef chases a runaway wheel of cheese down a hilly market street",
    "treatment": "Bright flat colors, thick outlines, elastic squash and stretch, exaggerated expressions and snappy slapstick timing with smears",
    "shots": [
      "Whip pan to the hero mid-yawn, body stretching like rubber before snapping back into shape",
      "Wide-angle close-up as the hero's eyes bulge at something just off screen",
      "Chase shot with the hero's legs spinning into a blur, dust puffs trailing behind",
      "The raccoon chef stops the wheel of cheese with a giant sandwich, then takes a tiny bow"
    ],
    "mode": "drawnFrame"
  },
  {
    "id": "romance",
    "name": "Romance",
    "sample": "Two adult lighthouse keepers trade letters hidden inside a weathered glass bottle across the bay",
    "treatment": "Soft diffused golden light, shallow focus with gentle bokeh, lingering takes, warm pastel palette and intimate close framing",
    "shots": [
      "Lingering close-up of the hero's hands holding a keepsake, soft bokeh lights behind",
      "Slow dolly toward the hero glancing back over a shoulder in warm golden-hour glow",
      "Over-the-shoulder two-shot as the hero shares a quiet laugh under drifting blossoms",
      "The two adult keepers read their last letter together as the lighthouse beam crosses the bay"
    ],
    "mode": "realFrame"
  },
  {
    "id": "adventure",
    "name": "Adventure",
    "sample": "A cartographer crosses a rope bridge to recover an ancient jade map tile from a jungle temple",
    "treatment": "Sweeping vistas and kinetic handheld energy, earthy saturated tones, sun flares, rising momentum from journey to discovery",
    "shots": [
      "Epic wide of the hero cresting a cliff edge as a vast valley unfolds beyond",
      "Side tracking shot across the swaying rope bridge as the jungle temple comes into view",
      "Low-angle shot of the hero hauling up a ledge as loose stones tumble past the lens",
      "Slow crane rise as the cartographer lifts the jade map tile over the jungle canopy"
    ],
    "mode": "realFrame"
  },
  {
    "id": "fantasy",
    "name": "Fantasy",
    "sample": "A lantern keeper must relight a glowing crystal seed to wake a sleeping floating forest",
    "treatment": "Luminous magical light, drifting motes and glowing runes, impossible floating architecture, rich jewel tones and wonder-paced reveals",
    "shots": [
      "Slow tilt up from glowing moss to the hero beneath islands floating in a violet sky",
      "Close-up of the hero's open palm as sparks of light gather into a spinning sigil",
      "Gliding tracking shot as the hero crosses a bridge of light forming beneath each step",
      "Wide reveal as the crystal seed takes root and the floating forest blooms into stars"
    ],
    "mode": "realFrame"
  },
  {
    "id": "suspense",
    "name": "Spooky story",
    "sample": "A night guard follows the ticking of an old brass pocket watch into a fog-filled museum wing",
    "treatment": "Moody low-key light, cool moonlit fog, long held silences and slow creeping camera, hinted shapes in shadow, eerie but never violent",
    "shots": [
      "Locked-off wide of the hero entering a fog-filled hallway, a single lamp flickering ahead",
      "Slow push in on the guard listening to the ticking just behind a display case",
      "Low angle past the hero's shoulder as a curtain sways with no breeze in the dark room",
      "The guard lifts a lantern and spots a sleepy cat curled around the ticking watch"
    ],
    "mode": "realFrame"
  },
  {
    "id": "game",
    "name": "Game trailer",
    "sample": "A scrap-built robot explorer hunts for the last working power core in a flooded megacity",
    "treatment": "Punchy beat-synced cuts, high-energy third-person angles, bold contrast and particle effects, escalating montage to a hero title pose",
    "shots": [
      "Third-person chase cam behind the hero dashing through a neon-lit corridor of obstacles",
      "Track the robot vaulting a broken railing towards a power core under the water",
      "Slow-motion freeze as the hero leaps mid-air, glowing energy trails suspended around them",
      "The robot slots the power core into its chest as the city lights up under the water"
    ],
    "mode": "dimensionalFrame"
  },
  {
    "id": "drama",
    "name": "Short drama",
    "sample": "A retired baker decides whether to sell the family's century-old wooden recipe box",
    "treatment": "Naturalistic window light, intimate handheld framing, performance-driven close-ups, muted tones and patient pauses before the turn",
    "shots": [
      "Quiet medium shot of the hero alone at a kitchen table, rain streaking the window behind",
      "Handheld close-up tracking the hero's face as a difficult decision slowly settles in",
      "Static wide holding on the hero at a doorway, hesitating with one hand on the frame",
      "The baker hugs the recipe box, keeps it and turns the shop sign over with a relieved smile"
    ],
    "mode": "realFrame"
  }
];

export function skillProject(skill) {
  const base = startMotion(motionTemplates.find(item=>item.id==='lost-map'));
  return {
    ...base, footage:false, subject:skill.sample, direction:skill.treatment, treatment:skill.mode,
    scenes:skill.shots.map(step=>({title:'',line:'',step})),
  };
}

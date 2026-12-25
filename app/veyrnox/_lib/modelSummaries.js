import { MODELS } from './tokens.js';

const SUMMARY = {
  'qwen3-tts': 'A script, read aloud in the voice you pick.',
  'wan-2.5-kie': 'Balanced text-to-video for flexible cinematic shots.',
  'kling-2.6-pro-kie': 'Polished motion and controlled cinematic scenes.',
  'kling-3.0-i2v': 'Animate a source image with strong motion control.',
  'kling-3.0-standard-i2v': 'Animate a source image faster, at a lower resolution than Kling 3.0 Pro.',
  'seedance-2.0-fast': 'Fast multi-shot concepts with image guidance.',
  'seedance-2.6-flash': 'Videos with sound from a prompt, 5 to 30 seconds long.',
  'seedance-2.6-flash-photo': 'Bring one photo to life with sound, 5 to 30 seconds long.',
  'magi-2': '1080p text-to-video with sound, in many aspect ratios.',
  'kling-avatar-v2': 'Talking avatar from a portrait and supplied audio.',
  latentsync: 'Synchronise a source video to supplied audio.',
  'hailuo-02-kie': 'Affordable, expressive image-to-video.',
  'veo-3.1-lite-kie': 'Lower-cost Veo video for quick concepts.',
  'nano-banana-pro-grsai': 'Detailed image generation for fast iteration.',
  'nano-banana-pro-edit': 'Edit an existing image with written instructions.',
  'nano-banana-kie': 'Fast, low-cost image generation.',
  'nano-banana-3': 'Realistic 2K images from a prompt, at a low price.',
  'nano-banana-3-edit': 'Edit a photo with written instructions, at 2K.',
  'flux-2-pro': 'Detailed, prompt-led image generation.',
  'seedream-4': 'High-resolution image concepts and artwork.',
  'topaz-upscale': 'Upscale an existing image by 2×.',
  'bria-bg-remove': 'Remove the background from an existing image.',
  'background-remove-fast': 'Quickly cut the subject out of an existing image.',
  'upscale-2x-clean': 'Double the size of a small image with a clean, sharp result.',
  'bria-expand': 'Expand an image into a new aspect ratio.',
  'ace-step': 'Generate a full music track from a prompt.',
  'ace-step-1.5': 'Higher-quality music with deeper prompt reasoning.',
  'suno-sounds': 'Create a focused sound effect from words.',
  'elevenlabs-sfx-v2': 'Create a focused sound effect from words.',
  'mmaudio-v2': 'Add matching sound to a short source video.',
  'elevenlabs-tts-turbo': 'Fast natural speech from a script.',
  'minimax-speech-2.6-hd': 'High-definition expressive speech.',
  'inworld-tts': 'Low-cost speech for prototypes and narration.',
  'elevenlabs-dialogue': 'Multi-speaker dialogue from a named script.',
};

const BADGES = {
  'kling-3.0-i2v': ['Image ref', '5 / 10s'],
  'kling-3.0-standard-i2v': ['Image ref', '5 / 10s'],
  'seedance-2.6-flash': ['With sound', '5 to 30s'],
  'seedance-2.6-flash-photo': ['Image ref', '5 to 30s'],
  'kling-avatar-v2': ['Image + audio', '5s'],
  latentsync: ['Video + audio', 'Lip sync'],
  'nano-banana-pro-edit': ['Image ref', 'Edit'],
  'nano-banana-3-edit': ['Image ref', 'Edit'],
  'topaz-upscale': ['Image ref', '2×'],
  'bria-bg-remove': ['Image ref', 'Cutout'],
  'background-remove-fast': ['Image ref', 'Cutout'],
  'upscale-2x-clean': ['Image ref', '2×'],
  'bria-expand': ['Image ref', 'Outpaint'],
  'mmaudio-v2': ['Video ref', 'Sound'],
  'elevenlabs-dialogue': ['Script', 'Multi-voice'],
};

const fallbackById = new Map(MODELS.map((model) => [model.id, model]));

export const FEATURED_MODEL_IDS = [
  'wan-2.5-kie',
  'kling-3.0-i2v',
  'nano-banana-pro-grsai',
  'flux-2-pro',
  'ace-step-1.5',
  'suno-sounds',
  'bria-bg-remove',
];

export function featuredModels(models = MODELS) {
  const byId = new Map(models.filter((model) => !model.staged).map((model) => [model.id, model]));
  return FEATURED_MODEL_IDS.map((id) => byId.get(id)).filter(Boolean);
}

export function modelSummary(model) {
  if (!model) return '';
  return SUMMARY[model.id] || (model.kind === 'video'
    ? 'Create a video from your prompt and available references.'
    : model.kind === 'audio'
      ? 'Create audio from a written brief.'
      : 'Create an image from a written brief.');
}

export function modelTag(model) {
  if (!model) return null;
  return model.tag || fallbackById.get(model.id)?.tag || (model.bestValue ? 'Best value' : null);
}

export function modelBadges(model) {
  if (!model) return [];
  if (BADGES[model.id]) return BADGES[model.id];
  if (model.isSpeech) return ['Script', 'Voice'];
  const durations = model.kind === 'video' && Array.isArray(model.durations)
    ? `${model.durations.join(' / ')}s`
    : null;
  return [model.kind === 'video' ? 'Text→video' : model.kind === 'audio' ? 'Text→audio' : 'Text→image', durations]
    .filter(Boolean);
}

import { publicModelId } from '../../../lib/publicModelIds.js';

const ASPECT = '16:9';

/**
 * The "No photo needed" row on the Templates page: clips we made here from words
 * alone, each with the exact prompt that made it. They are not gallery templates.
 * The gallery stays photo templates only (videoTemplateGallery.js). Record, with
 * the job behind each clip: docs/product/example-media-provenance.md
 */
export const NO_PHOTO_IDEAS = [
  {
    id: 'cold-drink',
    model: 'veo-3.1-lite-kie',
    video: '/showcase/veyrnox-veo-lite-product.mp4',
    poster: '/showcase/veyrnox-veo-lite-product.jpg',
    prompt: 'Wide premium product commercial, the entire glass bottle of sparkling citrus drink fully in frame from base to cap with generous empty space above it, centered on a glossy dark surface. Slow gentle camera push-in, water droplets sliding down the glass, orange slices and ice cubes splashing in slow motion around the base, bubbles rising, dramatic rim lighting, crisp fizz sound. Continuous motion throughout. Clean studio look.',
  },
  {
    id: 'talking-cat',
    model: 'veo-3.1-lite-kie',
    video: '/examples/talking-animals.mp4',
    poster: '/examples/talking-animals.jpg',
    prompt: 'Tight front-facing close-up of a fluffy ginger tabby cat looking straight into the camera on a sunlit kitchen counter, its mouth opening and closing clearly and continuously in time with speech like a cartoon talking animal, expressive eyebrows and whiskers moving, head bobbing slightly. A warm friendly voice says in English: "Good morning! Breakfast time already?" Photorealistic fur, shallow depth of field, steady camera, clear voice audio.',
  },
  {
    id: 'cafe-chat',
    model: 'veo-3.1-lite-kie',
    video: '/examples/avatar-dialogue.mp4',
    poster: '/examples/avatar-dialogue.jpg',
    prompt: `Medium two-shot of two fictional adults facing each other across a small cafe table, each looking at the other and actively speaking in turn with clearly visible lip movement, no drinking, hands resting on the table. The man speaks first, clearly in English: "Did you finish the plan?" Then the woman answers right away, smiling: "Almost, I'll send it tonight." Clear dialogue audio for both voices, natural expressions, warm sunlit cafe, steady camera, shallow depth of field.`,
  },
  {
    id: 'product-ad',
    model: 'veo-3.1-lite-kie',
    video: '/examples/ai-ad-clone.mp4',
    poster: '/examples/ai-ad-clone.jpg',
    prompt: 'Clean product ad in a bright minimal studio with a pastel backdrop: a fictional adult presenter holds up a plain matte-white skincare bottle with a blank label and says in English with an enthusiastic smile: "Simple, gentle, and made for every day." Natural lip-sync, smooth hand movement presenting the bottle to the camera, soft key light. Steady camera, realistic skin.',
  },
  {
    id: 'teacher',
    model: 'veo-3.1-lite-kie',
    video: '/examples/talking-avatar.mp4',
    poster: '/examples/talking-avatar.jpg',
    prompt: 'Cinematic medium close-up of a fictional friendly adult woman teacher in a bright modern classroom, facing the camera, speaking warmly and naturally with small hand gestures and natural blinking, her lips moving in sync as she says in English: "Welcome! Today we are going to explore something wonderful together." Soft daylight, shallow depth of field, bookshelves and a plain blank whiteboard behind her. Steady locked-off camera, realistic skin, natural motion, clear audio of her voice.',
  },
  {
    id: 'singer',
    model: 'veo-3.1-lite-kie',
    video: '/examples/singing-photo.mp4',
    poster: '/examples/singing-photo.jpg',
    prompt: 'Medium close-up of a fictional smiling young adult woman looking straight into the camera lens, performing a cheerful upbeat original pop song, singing "la la la, shine on, shine on" with a big joyful open smile, bright wide eyes, relaxed forehead, confident and happy, gentle head bounce to the beat. Warm softly blurred fairy lights behind her, plain cozy sweater, steady camera, realistic skin, nothing in her hands, no paper. Clear sung vocals with light upbeat backing music.',
  },
  {
    id: 'lantern-boat',
    model: 'muse-video-2',
    video: '/showcase/veyrnox-muse-lantern-boat.mp4',
    poster: '/showcase/veyrnox-muse-lantern-boat.jpg',
    prompt: "Cinematic wide shot at blue hour: a small red wooden sailing boat with a glowing lantern at its bow glides slowly towards the camera across a perfectly still mountain lake. Low mist drifts over the water, snow-dusted peaks catch the last pink light behind it, and the lantern's warm reflection ripples in the boat's wake. The boat stays centred in frame. Slow, smooth push-in, shallow depth of field, rich natural colour, realistic water physics. Gentle water lapping and a soft breeze. One continuous shot, no people, no text, no logos.",
  },
];

/** What the studio reads when it opens (landingDraft.js). */
export const ideaDraft = ({ prompt, model }) => ({ prompt, model, aspect: ASPECT });

export const ideaHref = ({ model }) => `/app/create?${new URLSearchParams({ model: publicModelId(model), aspect: ASPECT })}`;

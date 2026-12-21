/**
 * Models that were sold and are now switched off: their name and what they made.
 *
 * A customer keeps what a retired model made, but the live catalog no longer lists the model, so it cannot say what an
 * old creation is or what to call it. The stored file's type is asked first (lib/jobOutputKind.js); this list answers
 * when there is no stored file, and it always gives the name.
 *
 * A name here is for reading only. Nothing here is offered, priced or submitted.
 * Retiring a model in a migration means adding it here: tests/retiredModels.test.mjs reads the migrations and fails
 * when one is missing.
 */
import { internalModelId } from './publicModelIds.js';

const image = (name) => Object.freeze({ name, kind: 'image' });
const video = (name) => Object.freeze({ name, kind: 'video' });
const audio = (name) => Object.freeze({ name, kind: 'audio' });

export const RETIRED_MODELS = Object.freeze({
    'sana-1.5-4.8b': image('Sana 1.5 4.8B'),
    'nano-banana': image('Nano Banana'),
    'nano-banana-pro': image('Nano Banana Pro'),
    'nano-banana-pro-kie': image('Nano Banana Pro'),
    'nano-banana-pro-edit': image('Nano Banana Pro Edit'),
    'face-retouch': image('Skin retouch'),
    'face-enhance': image('Face enhancement'),
    'face-relight': image('Relight'),
    'face-makeup': image('Digital makeup'),
    'face-age': image('Age modify'),
    'face-costume': image('Costumes'),
    'wan-2.5': video('Wan 2.5'),
    'kling-2.6-pro': video('Kling 2.6 Pro'),
    'minimax-hailuo-02': video('MiniMax Hailuo 02'),
    'veo-3.1': video('Veo 3.1'),
    'veo-3.1-fast': video('Veo 3.1 Fast'),
    'veo-3.1-kie': video('Veo 3.1'),
    'veo-3.1-fast-kie': video('Veo 3.1 Fast'),
    'kling-o1-reference': video('Kling O1 · Reference'),
    latentsync: video('LatentSync'),
    'mmaudio-v2-video': video('MMAudio v2 · Video'),
    'mmaudio-v2': audio('MMAudio v2'),
    'ace-step': audio('ACE-Step'),
    'demucs-stems': audio('Demucs · Vocals and instruments'),
    'elevenlabs-sfx-v2': audio('ElevenLabs Sound Effects v2'),
    'elevenlabs-tts-turbo': audio('ElevenLabs TTS Turbo 2.5'),
    'elevenlabs-dialogue': audio('ElevenLabs Dialogue v3'),
    'minimax-speech-2.6-hd': audio('MiniMax Speech 2.6 HD'),
    'inworld-tts': audio('Inworld TTS'),
    'zonos2-voice-clone': audio('Zonos2 Voice Clone'),
    'verified-voice-tts': audio('Verified Voice TTS'),
});

/** @param {unknown} id a database or public model id @returns {{name: string, kind: 'image'|'video'|'audio'}|null} */
export function retiredModel(id) {
    const key = typeof id === 'string' ? internalModelId(id) : '';
    return Object.hasOwn(RETIRED_MODELS, key) ? RETIRED_MODELS[key] : null;
}

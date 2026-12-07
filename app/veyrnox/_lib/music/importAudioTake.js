// Bring the user's own audio file into the beat editor. The file is decoded in this browser to 48 kHz mono (the
// take format the beat editor plays and syncs) and placed on the Takes shelf, where it is added like a recorded take.
import { AUDIO_RATE } from './beat/beatAudioRules.mjs';
import { addShelfTake } from './instrumentShelf.js';

export const IMPORT_AUDIO_MAX_SEC = 600;
export const IMPORT_AUDIO_MAX_BYTES = 120 * 1000 * 1000;
export const IMPORT_AUDIO_ACCEPT = 'audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/aac,audio/ogg,audio/webm,audio/flac';

const offlineContext = () => {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) throw new Error("Sound isn't available in this browser");
  return Offline;
};

function browserDecode(bytes) {
  const Offline = offlineContext();
  return new Offline(1, 1, AUDIO_RATE).decodeAudioData(bytes);
}

// Web Audio decodes to the context's rate, but render through a 48 kHz graph if a browser hands back the file's own rate.
function browserResample(buffer) {
  const Offline = offlineContext();
  const context = new Offline(buffer.numberOfChannels, Math.ceil(buffer.length * AUDIO_RATE / buffer.sampleRate), AUDIO_RATE);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return context.startRendering();
}

function downmix(buffer) {
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
  }
  return mono;
}

/**
 * @param {{ name: string, type: string, size: number, arrayBuffer(): Promise<ArrayBuffer> }} file
 * @param {{ decode?: (bytes: ArrayBuffer) => Promise<AudioBuffer>, resample?: (buffer: AudioBuffer) => Promise<AudioBuffer> }} [deps]
 * @returns {Promise<{ id: string, label: string, samples: Float32Array, sampleRate: number, seconds: number }>}
 */
export async function importAudioFile(file, { decode = browserDecode, resample = browserResample } = {}) {
  if (!file?.type?.startsWith('audio/')) throw new Error('Choose an audio file (MP3, WAV, M4A, AAC, OGG or FLAC).');
  if (!(file.size > 0) || file.size > IMPORT_AUDIO_MAX_BYTES) throw new Error('Audio files must be at most 120 MB.');
  let buffer;
  try { buffer = await decode(await file.arrayBuffer()); } catch { throw new Error('This audio file could not be read. Try an MP3 or WAV.'); }
  if (!buffer?.length) throw new Error('This file has no audio.');
  if (buffer.sampleRate !== AUDIO_RATE) {
    try { buffer = await resample(buffer); } catch { throw new Error('This audio file could not be read. Try an MP3 or WAV.'); }
  }
  if (buffer.length > IMPORT_AUDIO_MAX_SEC * AUDIO_RATE) throw new Error('Audio files can be up to 10 minutes long.');
  const label = file.name.replace(/\.[a-z0-9]{1,5}$/i, '').trim() || 'Imported audio';
  const take = addShelfTake({ label, samples: downmix(buffer), sampleRate: AUDIO_RATE });
  if (!take) throw new Error('This file has no audio.');
  return take;
}

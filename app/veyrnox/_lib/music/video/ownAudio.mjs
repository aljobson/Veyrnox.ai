import { MAX_SECONDS, partBounds } from './storyboard.mjs';

// A person's own audio for a music video (ADR-0397). The device decodes the file and keeps only the chosen 5-30 s as a
// WAV, so any format the device can read works, and the server and the join see the one format they already accept.
export const OWN_AUDIO_ACCEPT = 'audio/*,.mp3,.m4a,.mp4a,.aac,.wav,.flac,.ogg,.opus,.aif,.aiff';
export const OWN_AUDIO_MAX_BYTES = 50 * 1024 * 1024;
/** A decoded file is held in memory in full, so a long one is refused before it is decoded. */
export const OWN_AUDIO_MAX_SECONDS = 15 * 60;
export const OWN_AUDIO_RATE = 44_100;
const NAME_MAX = 180;
const AUDIO_NAME = /\.(mp3|m4a|mp4a|aac|wav|flac|ogg|opus|aiff?)$/i;

export const ownAudioPath = (sourceId) => `/api/v1/music/videos/song?source_id=${encodeURIComponent(sourceId)}`;

export function ownAudioFileProblem(file) {
  if (!/^audio\//i.test(file?.type || '') && !AUDIO_NAME.test(file?.name || '')) return 'unreadable';
  // A phone may not report a size; the length checks bound the file then.
  if (file.size !== undefined && !(file.size > 0)) return 'unreadable';
  return file.size > OWN_AUDIO_MAX_BYTES ? 'tooLarge' : null;
}

export function ownAudioDurationProblem(seconds) {
  if (seconds > OWN_AUDIO_MAX_SECONDS) return 'tooLarge';
  return partBounds(seconds * 1000, 0, MAX_SECONDS) ? null : 'tooShort';
}

/** The file's name without its ending: what the song is called on the form. */
export const ownAudioTitle = (name) => String(name || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\.[a-z0-9]{2,5}$/i, '').trim() || 'audio';
export const ownAudioWavName = (name) => `${ownAudioTitle(name).slice(0, NAME_MAX - 4).trim()}.wav`;

/** The chosen part of a decoded AudioBuffer, in the shape the WAV encoder reads. At most two channels are kept. */
export function cutAudio(buffer, startMs, lengthSeconds) {
  const rate = buffer.sampleRate;
  const length = Math.round(lengthSeconds * rate);
  const start = Math.max(0, Math.min(Math.round((startMs / 1000) * rate), buffer.length - length));
  if (buffer.length < length) throw new RangeError('part_outside_audio');
  return {
    numberOfChannels: Math.min(2, buffer.numberOfChannels), length, sampleRate: rate,
    getChannelData: (channel) => buffer.getChannelData(channel).subarray(start, start + length),
  };
}

const PROBLEMS = { upload_budget_exceeded: 'full', source_in_use: 'inUse', sources_not_open: 'off', feature_unavailable: 'off' };
/** The words for a refused upload or removal: a key under app.music.video.own.err. */
export const ownAudioErrorKey = (code) => `app.music.video.own.err.${PROBLEMS[code] || 'upload'}`;

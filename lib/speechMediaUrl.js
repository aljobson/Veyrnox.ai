import { createMediaProxyToken, verifyMediaProxyToken } from './social/mediaProxyToken.js';

// fal's speech-to-text checks the file extension in the URL path (.mp3 .wav .m4a .ogg .flac .aac) and refuses a link to our
// extensionless-or-.mp4 R2 keys with unsupported_audio_format, even though it decodes the same bytes fine. So fal is handed a
// short-lived link on our own host that ends in .m4a and streams one clip (app/media/speech/[token]/route.js).
// No new secret: the token key is derived from FAL_KEY with its own label, so a token from here is useless to any other route.
const LABEL = 'speech-media:v1:';
const TTL_SECONDS = 900;
export const SPEECH_MEDIA_SUFFIX = '.m4a';

const secretFor = falKey => {
    if (typeof falKey !== 'string' || falKey.length < 32) throw new Error('speech_media_secret_unavailable');
    return LABEL + falKey;
};

/** @returns {Promise<string>} https URL on `origin` whose path ends in .m4a */
export async function speechMediaUrl(r2Key, origin, falKey, { ttl = TTL_SECONDS } = {}) {
    const token = await createMediaProxyToken({ r2Key, expiresInSeconds: ttl }, secretFor(falKey));
    return new URL(`/media/speech/${token}${SPEECH_MEDIA_SUFFIX}`, origin).toString();
}

/** @returns {Promise<string|null>} the R2 key, or null for anything malformed, forged or expired */
export async function resolveSpeechMediaToken(segment, falKey) {
    if (typeof segment !== 'string' || !segment.endsWith(SPEECH_MEDIA_SUFFIX)) return null;
    try { return await verifyMediaProxyToken(segment.slice(0, -SPEECH_MEDIA_SUFFIX.length), secretFor(falKey)); } catch { return null; }
}

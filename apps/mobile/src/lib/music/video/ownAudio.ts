import { File, Paths } from 'expo-file-system';
import * as rules from '../../../../../../app/veyrnox/_lib/music/video/ownAudio.mjs';
import * as wav from '../../../../../../app/veyrnox/_lib/performanceStudio.js';
import { ApiError, type ApiClient } from '../../api';
import { isRecord } from '../../responseShapes';
import type { MusicOwnedSourceFile } from '../client';
import type { MusicOwnedSource } from '../types';
import type { DraftSong } from './drafts';

// The person's own audio for a music video (ADR-0397). The rules are the website's; only reading and writing files is the phone's.
export interface DecodedAudio { readonly numberOfChannels: number; readonly length: number; readonly sampleRate: number; readonly duration: number; getChannelData(channel: number): Float32Array }
type Problem = 'unreadable' | 'tooLarge' | 'tooShort';
const { cutAudio, ownAudioDurationProblem, ownAudioErrorKey, ownAudioFileProblem, ownAudioTitle, ownAudioWavName, OWN_AUDIO_RATE } = rules as unknown as {
    cutAudio(buffer: DecodedAudio, startMs: number, lengthSeconds: number): Pick<DecodedAudio, 'numberOfChannels' | 'length' | 'sampleRate' | 'getChannelData'>;
    ownAudioDurationProblem(seconds: number): Problem | null;
    ownAudioErrorKey(code: string | undefined): string;
    ownAudioFileProblem(file: { name?: string; type?: string; size?: number }): Problem | null;
    ownAudioTitle(name: string): string; ownAudioWavName(name: string): string; OWN_AUDIO_RATE: number;
};
const { encodeAudioBufferAsWav } = wav as unknown as { encodeAudioBufferAsWav(buffer: ReturnType<typeof cutAudio>): Uint8Array };
export { ownAudioDurationProblem, ownAudioErrorKey, ownAudioFileProblem, ownAudioTitle };

const SONG = '/api/v1/music/videos/song';

/** Whether the server takes uploaded audio now. An empty id is answered before the rate limit and the database. */
export async function probeOwnAudio(api: Pick<ApiClient, 'request'>): Promise<boolean> {
    try { await api.request(`${SONG}?source_id=`); return false; }
    catch (error) { return error instanceof ApiError && error.status === 400 && error.code === 'source_id_required'; }
}

/** A short-lived link to an uploaded source, for its owner. */
export async function getOwnAudio(api: Pick<ApiClient, 'request'>, sourceId: string): Promise<{ url: string }> {
    const value = await api.request<unknown>(`${SONG}?source_id=${encodeURIComponent(sourceId)}`);
    if (!isRecord(value) || typeof value.url !== 'string' || !/^https:\/\//.test(value.url)) throw new ApiError(200, 'bad_response');
    return { url: value.url };
}

const LENGTH_WAIT_MS = 5000;
/** Without a known length, a larger file could decode to more memory than a phone gives an app. */
const UNKNOWN_LENGTH_MAX_BYTES = 10 * 1024 * 1024;

/** The length in the file's header, or null when the phone cannot say. Nothing is decoded or played. */
export function readAudioSeconds(uri: string): Promise<number | null> {
    const { createAudioPlayer } = require('expo-audio') as typeof import('expo-audio');
    return new Promise(resolve => {
        const player = createAudioPlayer({ uri });
        const done = (seconds: number | null) => { clearTimeout(timer); subscription.remove(); player.remove(); resolve(seconds); };
        const known = (seconds: number) => Number.isFinite(seconds) && seconds > 0;
        const subscription = player.addListener('playbackStatusUpdate', status => { if (status.isLoaded && known(status.duration)) done(status.duration); });
        const timer = setTimeout(() => done(known(player.duration) ? player.duration : null), LENGTH_WAIT_MS);
        if (player.isLoaded && known(player.duration)) done(player.duration);
    });
}

/** A decoded file is held in memory in full, so its length is checked before it is decoded. */
export async function beforeDecodeProblem(uri: string, size: number | undefined): Promise<Problem | null> {
    const seconds = await readAudioSeconds(uri).catch(() => null);
    if (seconds !== null) return ownAudioDurationProblem(seconds);
    return (size ?? Infinity) > UNKNOWN_LENGTH_MAX_BYTES ? 'tooLarge' : null;
}

export async function decodeOwnAudio(uri: string): Promise<DecodedAudio> {
    const { decodeAudioData } = require('react-native-audio-api') as { decodeAudioData(input: string, sampleRate?: number): Promise<DecodedAudio> };
    return decodeAudioData(uri, OWN_AUDIO_RATE);
}

/** Writes the chosen part to the cache as the WAV that is uploaded. */
export function writeOwnAudioPart(buffer: DecodedAudio, startMs: number, lengthSeconds: number, name: string, key: string): MusicOwnedSourceFile {
    const bytes = encodeAudioBufferAsWav(cutAudio(buffer, startMs, lengthSeconds));
    const file = new File(Paths.cache, `veyrnox-own-audio-${key}.wav`);
    file.create({ overwrite: true });
    file.write(bytes);
    return { uri: file.uri, name: ownAudioWavName(name), size: bytes.byteLength, mimeType: 'audio/wav' };
}

export const ownAudioSong = (source: Pick<MusicOwnedSource, 'id' | 'filename'>): DraftSong =>
    ({ versionId: source.id, songId: '', jobId: '', title: ownAudioTitle(source.filename), singer: null, own: true });

import { SONG_PROMPT_MAX } from './music/createHandoff';
import { MUSIC_VIDEO_MODELS } from './music/video/shared';

// ADR-0406: one prompt box for everything Create makes. Off unless the build sets EXPO_PUBLIC_ONE_CREATE_BOX;
// off is today's Create screen, untouched.
export const oneCreateBox = (value: string | undefined = process.env.EXPO_PUBLIC_ONE_CREATE_BOX): boolean => value === 'true';

export type HandedType = 'song' | 'musicVideo';
const LIMIT: Record<HandedType, number> = { song: SONG_PROMPT_MAX, musicVideo: MUSIC_VIDEO_MODELS[0].promptMax };

/** How many characters too long these words are for the Song or Music Video screen. An emoji counts as one, as in those screens. */
export const wordsOver = (type: HandedType, words: string): number => Math.max(0, [...words.trim()].length - LIMIT[type]);

/** The screen that makes a song or a music video, with the words so far. */
export const handedRoute = (type: HandedType, words = '') => {
    const text = words.trim();
    return type === 'song'
        ? { pathname: '/music/create' as const, params: text ? { templatePrompt: text } : {} }
        : { pathname: '/music/videos/new' as const, params: text ? { idea: text } : {} };
};

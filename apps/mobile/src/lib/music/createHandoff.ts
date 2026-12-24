import { DISCOVER_SEEDS, buildSamplePrompt } from './discoverSeeds';
import { isCurrentMusicDailyChallenge } from './dailyChallenge';
import type { MusicEntitlements, MusicInputSnapshot } from './types';

type Input = Pick<MusicInputSnapshot, 'mode' | 'prompt' | 'title' | 'lyrics' | 'styles'>;
type Translate = (key: string) => string;

/** The most a song description can hold, here and on the server. */
export const SONG_PROMPT_MAX = 500;

/** Cuts a template title by character, as the 80-character limit counts it, so an emoji is never split in half. */
export const handoffTitle = (title?: string): string => Array.from(title?.trim() ?? '').slice(0, 80).join('');

/** Pure handoff resolver used by Create after entitlements arrive. It never quotes or submits. */
export function resolveMusicCreateHandoff(options: {
    sampleId?: string;
    challengeId?: string;
    templatePrompt?: string;
    templateTitle?: string;
    entitlements: MusicEntitlements | null;
    input: Input;
    rights: boolean;
    touched: boolean;
    pending: boolean;
    translate: Translate;
    now?: number;
}): { prompt: string; title: string } | null {
    const sample = DISCOVER_SEEDS.find(seed => seed.id === options.sampleId);
    const templatePrompt = options.templatePrompt?.trim();
    if (!sample && !options.challengeId && !templatePrompt) return null;
    const input = options.input;
    if (options.touched || options.pending || input.mode !== 'simple' || input.prompt || input.title
        || input.lyrics || input.styles || options.rights) return null;
    if (sample) return { prompt: buildSamplePrompt(sample), title: sample.title };
    if (templatePrompt) return { prompt: Array.from(templatePrompt).slice(0, SONG_PROMPT_MAX).join(''), title: handoffTitle(options.templateTitle) };
    const daily = options.entitlements?.features.dailyChallenge ? options.entitlements.daily_challenge : undefined;
    if (!daily || daily.id !== options.challengeId || !isCurrentMusicDailyChallenge(daily, options.now)) return null;
    return { prompt: options.translate(daily.prompt_key), title: options.translate(daily.title_key) };
}

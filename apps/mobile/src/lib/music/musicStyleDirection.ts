import { augmentMusicStyle } from './musicWriting';

// Mirror of web `musicStyleDirection.js` (split/replace only). The saved style holds the user's words
// plus one "[Smart direction: …]" suffix that the chips own; tools change only the words.
const LABELS = { voice: 'Voice', genre: 'Genre', mood: 'Mood', tempo: 'Tempo', structure: 'Song structure' } as const;
type Key = keyof typeof LABELS;
const OPTIONS: Record<Key, readonly string[]> = {
    voice: ['Female vocal', 'Male vocal', 'Duet', 'Choir', 'Spoken word', 'Instrumental'],
    genre: ['Pop', 'Rock', 'Hip-hop', 'R&B', 'Electronic', 'Cinematic', 'Folk', 'Jazz', 'Classical'],
    mood: ['Uplifting', 'Melancholic', 'Romantic', 'Dark', 'Dreamy', 'Energetic', 'Calm', 'Triumphant'],
    tempo: ['72 BPM · Slow', '84 BPM · Steady', '108 BPM · Driving', '128 BPM · Fast'],
    structure: ['Verse · chorus', 'Verse · pre-chorus · chorus', 'Intro · verse · chorus · bridge · outro', 'Loop / ambient progression'],
};
const KEYS = Object.keys(LABELS) as Key[];
const DIRECTION_SUFFIX = /\n?\[Smart direction: ([^\]]*)\]\s*$/u;

export function splitMusicStyleDirection(styles: string): { text: string; direction: Record<Key, string> } {
    const value = String(styles || '');
    const match = value.match(DIRECTION_SUFFIX);
    const direction: Record<Key, string> = { voice: '', genre: '', mood: '', tempo: '', structure: '' };
    if (!match || match.index === undefined) return { text: value, direction };
    for (const part of match[1].split(';')) {
        const at = part.indexOf(':');
        const label = part.slice(0, at).trim();
        const choice = part.slice(at + 1).trim();
        const key = KEYS.find(item => LABELS[item] === label);
        if (key && OPTIONS[key].includes(choice)) direction[key] = choice;
    }
    return { text: value.slice(0, match.index), direction };
}

export function replaceMusicStyleText(styles: string, text: string, max = Infinity): string {
    const { direction } = splitMusicStyleDirection(styles);
    const advanced = KEYS.map(key => direction[key] ? `${LABELS[key]}: ${direction[key]}` : '').filter(Boolean).join('; ');
    if (!advanced) return Number.isFinite(max) ? Array.from(text).slice(0, max).join('') : text;
    const suffix = `[Smart direction: ${advanced}]`;
    const room = Number.isFinite(max) ? Math.max(0, max - Array.from(suffix).length - 1) : Infinity;
    const words = Array.from(text).slice(0, room).join('');
    return `${words}${words ? '\n' : ''}${suffix}`;
}

/** Expand style, as web does: augment only the user's words and keep the Smart direction suffix last. */
export function expandMusicStyle(styles: string, max: number): string {
    return replaceMusicStyleText(styles, augmentMusicStyle(splitMusicStyleDirection(styles).text, max), max);
}

/** What a Smart direction voice means for the song's own settings. Other voices sing, without a chosen gender. */
export function musicVoiceSettings(voice: string): { instrumental: boolean; vocalGender: 'auto' | 'female' | 'male' } {
    return { instrumental: voice === 'Instrumental', vocalGender: voice === 'Female vocal' ? 'female' : voice === 'Male vocal' ? 'male' : 'auto' };
}

/** True when the person gave no words and no choice beyond the voice: that alone does not describe a song. */
export function musicDirectionMissing(value: string): boolean {
    const { text, direction } = splitMusicStyleDirection(value);
    return !text.trim() && !direction.genre && !direction.mood && !direction.tempo && !direction.structure;
}

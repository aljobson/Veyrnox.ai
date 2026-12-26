import { LICENSED_TRACKS } from './licensedTracks';
import { rawText } from '../i18n';

export function matchesMusic(query: string, ...fields: (string | undefined)[]) {
    const term = query.trim().toLowerCase();
    return !term || fields.some(field => field && rawText(field).toLowerCase().includes(term));
}

/** The picture for a mood: the cover of its first track. */
export const moodTrack = (mood: string) => LICENSED_TRACKS.find(track => track.category === mood);

// Discover lists only real, playable tracks (unplayable text-only DISCOVER_SEEDS are omitted).
export function browseMusic(query: string, mood: string) {
    const labels = new Map<string, string>();
    for (const track of LICENSED_TRACKS) if (!labels.has(track.category)) labels.set(track.category, track.category);
    const accepts = (category: string, ...fields: string[]) =>
        (mood === 'all' || mood === category) && matchesMusic(query, category, labels.get(category), ...fields);
    const groups = Array.from(labels, ([category, label]) => ({
        category, label, tracks: LICENSED_TRACKS.filter(track => track.category === category && accepts(category, track.title, track.creator)),
    })).filter(group => group.tracks.length);
    return { labels, groups };
}

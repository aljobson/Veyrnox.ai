import { DISCOVER_SEEDS } from './discoverSeeds';
import { LICENSED_TRACKS } from './licensedTracks';
import { t, rawText } from '../i18n';

export function matchesMusic(query: string, ...fields: (string | undefined)[]) {
    const term = query.trim().toLowerCase();
    return !term || fields.some(field => field && rawText(field).toLowerCase().includes(term));
}

export function browseMusic(query: string, mood: string) {
    const labels = new Map<string, string>();
    for (const seed of DISCOVER_SEEDS) labels.set(seed.mood, t(`musicDiscover.mood.${seed.mood}`));
    for (const track of LICENSED_TRACKS) if (!labels.has(track.category)) labels.set(track.category, track.category);
    const accepts = (category: string, ...fields: string[]) =>
        (mood === 'all' || mood === category) && matchesMusic(query, category, labels.get(category), ...fields);
    const templates = DISCOVER_SEEDS.filter(seed => accepts(seed.mood, seed.title, seed.creator, seed.musicalKey, String(seed.bpm)));
    const groups = Array.from(labels, ([category, label]) => ({
        category, label, tracks: LICENSED_TRACKS.filter(track => track.category === category && accepts(category, track.title, track.creator)),
    })).filter(group => group.tracks.length);
    return { labels, templates, groups };
}

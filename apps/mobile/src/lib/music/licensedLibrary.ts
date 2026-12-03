import { API_BASE } from '../api';
import { LICENSED_BASE_PATH, LICENSED_DIRECTIONS, LICENSED_TRACKS, type LicensedTrack } from './licensedTracks';

// The Licensed music library on the phone: the same tracks and category directions as the web (Discover > Licensed music).
export const LICENSED_ALL = 'All';
export const LICENSED_PAGE = 12;
export const LICENSED_CATEGORIES: readonly string[] = [LICENSED_ALL, ...new Set(LICENSED_TRACKS.map((track) => track.category))];

export const licensedAudioUrl = (track: LicensedTrack, base: string = API_BASE): string => `${base}${LICENSED_BASE_PATH}${track.file}`;
export const licensedArtworkUrl = (track: LicensedTrack, base: string = API_BASE): string => `${base}${LICENSED_BASE_PATH}${track.artwork}`;

export function tracksIn(category: string, query = ''): LicensedTrack[] {
    const term = query.trim().toLocaleLowerCase();
    return LICENSED_TRACKS.filter((track) => (category === LICENSED_ALL || track.category === category)
        && (!term || `${track.title} ${track.creator}`.toLocaleLowerCase().includes(term)));
}

export function formatDuration(seconds: number): string {
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

// A track becomes a Simple-mode start: its category's style direction. The recording itself is never generation input.
export function licensedStart(track: LicensedTrack): { templatePrompt: string; templateTitle: string } | null {
    const direction = LICENSED_DIRECTIONS[track.category];
    return direction ? { templatePrompt: direction.slice(0, 200), templateTitle: track.title.slice(0, 120) } : null;
}

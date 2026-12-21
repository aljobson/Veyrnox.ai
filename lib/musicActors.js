import { isUuidLoose } from './validate.js';

/** Opaque public identity only; absent or malformed ids are omitted. */
export const musicActorField = (value, key = 'creator_id') => typeof value === 'string' && isUuidLoose(value) ? { [key]: value } : {};

export function publicMusicCreator(row) {
    const { creator_id: actor, ...fields } = row;
    return { ...fields, ...musicActorField(actor) };
}

/** A public creator profile exists only while it has a published song or album; an emptied one answers like an unknown handle. */
export const publicMusicProfileHasContent = (tracks, albums) =>
    (Array.isArray(tracks) && tracks.length > 0) || (Array.isArray(albums) && albums.length > 0);

/** Videos playing at once in the Library. Each one is a native player with its own decoder and buffers. */
export const MAX_PLAYING = 3;
/** Addresses and posters kept for rows already seen. More than any screenful; a row that comes back asks again. */
export const MAX_REMEMBERED = 40;

/** Which videos play: the ones in the middle of what is on screen. */
export function playingPreviews(visibleIds: readonly string[], isVideo: (id: string) => boolean): string[] {
    const videos = visibleIds.filter(isVideo);
    const first = Math.max(0, Math.floor((videos.length - MAX_PLAYING) / 2));
    return videos.slice(first, first + MAX_PLAYING);
}

/** `record` with `key` as its newest entry, and the oldest entries past `limit` gone. Entries in `keep` are never dropped. */
export function remember<T>(record: Readonly<Record<string, T>>, key: string, value: T, keep: readonly string[], limit = MAX_REMEMBERED): Record<string, T> {
    const others = Object.entries(record).filter(([id]) => id !== key);
    const extra = Math.max(0, others.length + 1 - limit);
    const dropped = new Set(others.map(([id]) => id).filter(id => !keep.includes(id)).slice(0, extra));
    return Object.fromEntries([...others.filter(([id]) => !dropped.has(id)), [key, value]]);
}

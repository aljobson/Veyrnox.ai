const BADGES = Object.freeze({ device: 'This device', editor: 'Saved edit', master: 'Film Studio' });
// Icon names for <Icon>: a tile with no picture shows its kind.
const SYMBOLS = Object.freeze({ video: 'play', audio: 'musicNote', image: 'image' });

export const libraryBadge = source => BADGES[source] || 'Generated';

const safeLink = url => (typeof url === 'string' && url.startsWith('https://') ? url : null);

/** What one Library tile shows. The preview link is the short-lived one fetched while listing; it is never stored. */
export function libraryTile(item) {
    const url = safeLink(item.previewUrl);
    return {
        name: `${item.kind}: ${item.label} · ${libraryBadge(item.source)}`,
        badge: libraryBadge(item.source),
        symbol: SYMBOLS[item.kind] || SYMBOLS.image,
        preview: url && (item.kind === 'image' || item.kind === 'video') ? { type: item.kind, url } : null,
    };
}

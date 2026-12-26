const TEXT_NETWORKS = new Set(['facebook', 'twitter', 'linkedin', 'threads', 'bluesky', 'gmb']);

/** A post that never had media. One whose media has gone still has a row in `media`, and must fail rather than go out as bare words. */
export const isTextPost = (target) => TEXT_NETWORKS.has(target.network) && !target.media_type
    && Array.isArray(target.media) && target.media.length === 0;

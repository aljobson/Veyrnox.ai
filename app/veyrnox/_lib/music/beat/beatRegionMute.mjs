import { edit, BeatRefusal } from './beatOps.mjs';
// ADR-0393: a clip may carry `mute: true` in a version 5 document. Absent means audible and
// `mute: false` is never stored. A muted clip is silent everywhere a muted track is.
export const regionMuted = (region) => region?.mute === true;
export const regionAudible = (track, region, solo = false) => !track.mute && !(solo && !track.solo) && !regionMuted(region);

export function setRegionMute(doc, regionId, muted, now = Date.now()) {
  if (doc.version !== 5) throw new BeatRefusal('region_mute_requires_v5', 'region_mute_requires_v5');
  if (typeof muted !== 'boolean') throw new BeatRefusal('invalid_region_mute', 'invalid_region_mute');
  if (!doc.tracks.some((t) => t.regions.some((r) => r.id === regionId))) throw new BeatRefusal('region_not_found', 'region_not_found');
  return edit(doc, now, (d) => {
    const region = d.tracks.flatMap((t) => t.regions).find((r) => r.id === regionId);
    if (muted) region.mute = true; else delete region.mute;
  });
}

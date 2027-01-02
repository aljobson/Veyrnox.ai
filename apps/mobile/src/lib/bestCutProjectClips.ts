import type { BestCutClip } from './bestCutFlow';
import type { DeviceFile } from './editorDeviceMedia';
import type { SkippedClip } from './bestCutProblems';
import { t } from './i18n';
import type { Media, Timeline } from './nativeEditorModel';

export const MAX_BEST_CUT_CLIPS = 10;
/** `pieces` counts the timeline clips that `clips` covers: more than `clips.length` when some share a video. */
export type BestCutProjectClips = { clips: BestCutClip[]; skipped: SkippedClip[]; pieces: number };

function cleanProjectMedia(media: Media, frames: number): Media {
    const clean: Media = {
        id: media.id,
        kind: 'video',
        name: String(media.name || 'Clip').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120) || 'Clip',
        frames: Math.max(1, Math.round(frames)),
        hasAudio: typeof media.hasAudio === 'boolean' ? media.hasAudio : true,
        width: Math.max(0, Math.min(16384, Math.round(Number(media.width) || 0))),
        height: Math.max(0, Math.min(16384, Math.round(Number(media.height) || 0))),
    };
    if (media.sourceName !== undefined) clean.sourceName = media.sourceName;
    if (media.folder !== undefined) clean.folder = media.folder;
    if (media.attribution !== undefined) clean.attribution = media.attribution;
    if (media.assetSource !== undefined) clean.assetSource = media.assetSource;
    return clean;
}

/**
 * Converts the current editor project into Best Cut inputs in visual order.
 * A source used by several timeline clips is analysed once; the accepted plan
 * can still select multiple ranges from that source. Every source left out is
 * returned with the reason.
 */
export function bestCutProjectClips(timeline: Timeline, files: Readonly<Record<string, DeviceFile>>): BestCutProjectClips {
    const seen = new Set<string>();
    const used = new Set<string>();
    const clips: BestCutClip[] = [];
    const skipped: SkippedClip[] = [];
    const ordered = [...timeline.video].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
    for (const clip of ordered) {
        const id = clip.mediaId;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const media = timeline.media[id];
        const skip = (reason: string) => skipped.push({ name: media?.name || t('editorParity.videoNumber', { n: seen.size }), reason });
        if (media?.kind && media.kind !== 'video') { skip(t('bestCut.skipPhoto')); continue; }
        if (!media) { skip(t('bestCut.skipMissing')); continue; }
        const frames = Math.max(media.frames ?? 0, (clip.in ?? 0) + clip.len);
        const duration = frames / Math.max(1, timeline.fps);
        if (!Number.isFinite(duration) || duration <= 0) { skip(t('editorSpeech.sourceUnreadable')); continue; }
        const file = files[id];
        const source = id.startsWith('j-') ? { type: 'job' as const, jobId: id.slice(2) } : undefined;
        if (!file && !source) { skip(t('bestCut.skipMissing')); continue; }
        if (clips.length >= MAX_BEST_CUT_CLIPS) { skip(t('bestCut.skipLimit')); continue; }
        used.add(id);
        clips.push({ media: cleanProjectMedia(media, frames), duration, ...(file ? { file } : {}), ...(source ? { source } : {}) });
    }
    return { clips, skipped, pieces: ordered.filter(clip => used.has(clip.mediaId ?? '')).length };
}

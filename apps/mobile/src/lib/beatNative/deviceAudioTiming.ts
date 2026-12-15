import type { TimedSegment } from './audioJoin';

export const IMPORT_SAMPLE_RATE = 48_000;
/** The native reader gives at most 30 seconds at a time, and can add up to a packet to what was asked for. */
export const IMPORT_PIECE_SECONDS = 29;
/** Neighbouring pieces share this much, so that a join never lies at the edge of a piece. */
export const IMPORT_OVERLAP_SECONDS = 1;
export const IMPORT_MAX_SECONDS = 600;
export const IMPORT_MAX_FRAMES = IMPORT_SAMPLE_RATE * IMPORT_MAX_SECONDS;
/** Bounded empty-lead scan when a container hides a long empty edit inside a 0-based track timeRange. */
export const IMPORT_MAX_EMPTY_SCAN_SECONDS = 7_200;

export type TrackTimingInfo = {
    durationUs: number;
    audioStartUs?: number;
    audioDurationUs?: number;
};

export type TrackBounds = {
    trackStartFrame: number;
    fileEndFrame: number;
};

export type StructuralOrigin = {
    originFrame: number;
    windowEndFrame: number;
    totalFrames: number;
    skippedLead: boolean;
    cut: boolean;
};

/** Converts microseconds to integer 48 kHz frames without per-chunk float drift. */
export function usToFrame(us: number, sampleRate = IMPORT_SAMPLE_RATE): number {
    return Math.round((us * sampleRate) / 1_000_000);
}

export function frameToSec(frame: number, sampleRate = IMPORT_SAMPLE_RATE): number {
    return frame / sampleRate;
}

/** Validates inspect metadata and computes integer-frame track bounds `[trackStartFrame, fileEndFrame)`. */
export function planTrackBounds(info: TrackTimingInfo, sampleRate = IMPORT_SAMPLE_RATE): TrackBounds | null {
    if (!Number.isFinite(info.durationUs) || info.durationUs <= 0) return null;
    const trackStartUs = info.audioStartUs ?? 0;
    if (!Number.isFinite(trackStartUs) || trackStartUs < 0) return null;
    if (info.audioDurationUs !== undefined && (!Number.isFinite(info.audioDurationUs) || info.audioDurationUs <= 0)) return null;
    const trackEndUs = info.audioDurationUs === undefined ? info.durationUs : trackStartUs + info.audioDurationUs;
    if (!Number.isFinite(trackEndUs) || !(trackEndUs > trackStartUs)) return null;
    const trackStartFrame = usToFrame(trackStartUs, sampleRate);
    const fileEndFrame = usToFrame(trackEndUs, sampleRate);
    if (!Number.isSafeInteger(trackStartFrame) || !Number.isSafeInteger(fileEndFrame) || fileEndFrame <= trackStartFrame) return null;
    return { trackStartFrame, fileEndFrame };
}

/** Validates decoded PCM timing segments strictly against expected frame count. Never falls back to assumed timing. */
export function validateTimingSegments(
    segments: readonly TimedSegment[] | undefined,
    expectedFrames: number,
): segments is readonly TimedSegment[] {
    if (!Array.isArray(segments) || segments.length === 0 || !Number.isSafeInteger(expectedFrames) || expectedFrames <= 0) return false;
    let nextOffset = 0;
    let previousTimestampUs = -1;
    for (const segment of segments) {
        if (!segment || typeof segment !== 'object') return false;
        if (!Number.isSafeInteger(segment.offsetFrames) || segment.offsetFrames !== nextOffset) return false;
        if (!Number.isSafeInteger(segment.frames) || segment.frames <= 0) return false;
        if (!Number.isSafeInteger(segment.timestampUs) || segment.timestampUs < 0 || segment.timestampUs <= previousTimestampUs) return false;
        nextOffset += segment.frames;
        if (!Number.isSafeInteger(nextOffset) || nextOffset > expectedFrames) return false;
        previousTimestampUs = segment.timestampUs;
    }
    return nextOffset === expectedFrames;
}

/** True when any sample is non-zero. Uses no loudness threshold so quiet fades and low-level stems are preserved. */
export function hasNonZeroSample(samples: Float32Array): boolean {
    for (let index = 0; index < samples.length; index++) {
        if (samples[index] !== 0) return true;
    }
    return false;
}

/**
 * True ONLY when the native decoder explicitly reports (`synthesizedSilence === true`) that AVAssetReader
 * produced zero sample buffers in `[fromSec, toSec]` and materialized bounded silence, matching the single
 * all-zero segment contract.
 *
 * Fails closed when `synthesizedSilence` is `false` or absent: genuine encoded silence — even a single
 * all-zero decoded buffer spanning the entire window — returns `false` so intentional silence is never
 * misclassified as a container empty-lead gap across the 600s boundary.
 */
export function isSynthesizedEmptyWindow(
    samples: Float32Array,
    segments: readonly TimedSegment[],
    fromSec: number,
    toSec: number,
    synthesizedSilence?: boolean,
    sampleRate = IMPORT_SAMPLE_RATE,
): boolean {
    if (synthesizedSilence !== true) return false;
    if (segments.length !== 1) return false;
    const only = segments[0];
    const expectedStartUs = Math.round(fromSec * 1_000_000);
    const expectedFrames = Math.round((toSec - fromSec) * sampleRate);
    if (only.offsetFrames !== 0 || only.frames !== expectedFrames || Math.abs(only.timestampUs - expectedStartUs) > 1) return false;
    return !hasNonZeroSample(samples);
}

/**
 * Structural origin rule:
 * - Preserve time zero when first playable media starts inside [0, 600s) (`firstMediaFrame < maxFrames`).
 * - Rebase to `firstMediaFrame` only when structural media starts at or after 600s (`firstMediaFrame >= maxFrames`),
 *   since [0, 600s) contains no playable media.
 * - Report skipped-lead and cut-tail independently so the UI can show distinct, accurate notices.
 */
export function resolveStructuralOrigin(
    firstMediaFrame: number,
    fileEndFrame: number,
    maxFrames = IMPORT_MAX_FRAMES,
): StructuralOrigin {
    const skippedLead = firstMediaFrame >= maxFrames;
    const originFrame = skippedLead ? firstMediaFrame : 0;
    const windowEndFrame = Math.min(fileEndFrame, originFrame + maxFrames);
    const totalFrames = Math.max(1, windowEndFrame - originFrame);
    const cut = fileEndFrame - originFrame > maxFrames;
    return { originFrame, windowEndFrame, totalFrames, skippedLead, cut };
}

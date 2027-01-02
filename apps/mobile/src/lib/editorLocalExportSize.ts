import { DURATION_LIMITS } from '../../../../lib/editorServerRenderTranslate.js';
import type { EditorServerExportResolution } from './editorExportPreferences';
import { exportsThroughMemory, FIRST_EXPORT_LIMITS, type EditorExportLimits } from './editorMedia/exportLimits';
import { canvasPixelSize, canvasResolutionSize, framesIn, type Canvas, type Timeline } from './nativeEditorModel';

export const localExportDimensions = (canvas: Canvas) => canvasPixelSize(canvas.aspect_ratio, canvas.aspect_ratio === '1:1' ? 960 : 1280,
    canvas.aspect_ratio === '1:1' ? 960 : 1280);
const MAX_LOCAL_EXPORT_PIXELS = 1280 * 720;
export const fittedLocalExportDimensions = (canvas: Canvas) => {
    const desired = localExportDimensions(canvas);
    if (desired.width * desired.height <= MAX_LOCAL_EXPORT_PIXELS) return desired;
    const scale = Math.sqrt(MAX_LOCAL_EXPORT_PIXELS / (desired.width * desired.height));
    return { width: Math.max(2, Math.floor(desired.width * scale / 2) * 2), height: Math.max(2, Math.floor(desired.height * scale / 2) * 2) };
};
export type LocalExportQuality = 'compact' | 'standard' | 'high';
export type LocalExportCodec = 'h264' | 'hevc';
export type LocalExportResolution = '720p' | '1080p' | '4k';
export type LocalExportFrameRate = 24 | 25 | 30 | 60;
export const selectedLocalExportDimensions = (canvas: Canvas, resolution: LocalExportResolution) => {
    const edge = resolution === '720p' ? 720 : resolution === '1080p' ? 1080 : 2160;
    return canvasResolutionSize(canvas.aspect_ratio, edge) ?? fittedLocalExportDimensions(canvas);
};
export const LOCAL_EXPORT_QUALITY: Readonly<Record<LocalExportQuality, { videoBitRate: number; audioBitRate: number }>> = Object.freeze({
    compact: { videoBitRate: 3_000_000, audioBitRate: 128_000 },
    standard: { videoBitRate: 6_000_000, audioBitRate: 192_000 },
    high: { videoBitRate: 10_000_000, audioBitRate: 256_000 },
});
/** The sizes that this phone makes itself. A larger one goes to cloud export. */
export const phoneResolutions = (limits: EditorExportLimits): readonly LocalExportResolution[] =>
    limits.pixels >= UHD_PIXELS ? ['720p', '1080p', '4k'] : limits.pixels >= FULL_HD_PIXELS ? ['720p', '1080p'] : ['720p'];
const HD_PIXELS = 1280 * 720, FULL_HD_PIXELS = 1920 * 1080, UHD_PIXELS = 3840 * 2160, MOST_VIDEO_BITS = 50_000_000, FILE_OVERHEAD_BYTES = 1024 * 1024;
// The writer aims at a rate and can end above it, and a file over the limit is refused after the whole export.
const SAFE_SHARE = .9, FIRST_VIDEO_BITS = 6_400_000;
/** How many times the bits of a 720p picture this size gets. Above 1080p each pixel needs fewer of them. */
const sizeShare = (pixels: number) => pixels <= FULL_HD_PIXELS ? Math.max(1, pixels / HD_PIXELS)
    : FULL_HD_PIXELS / HD_PIXELS * (pixels / FULL_HD_PIXELS) ** .75;
/** The chosen quality at this size, and never more than the file may hold. */
export function localExportRates(quality: LocalExportQuality, size: { width: number; height: number }, seconds: number, limits: EditorExportLimits) {
    const { videoBitRate, audioBitRate } = LOCAL_EXPORT_QUALITY[quality];
    // An older build keeps the rates it always had: they fit its longest export.
    if (!exportsThroughMemory(limits)) return { videoBitRate: Math.min(videoBitRate, FIRST_VIDEO_BITS), audioBitRate };
    const room = Math.floor((limits.bytes - FILE_OVERHEAD_BYTES) * SAFE_SHARE * 8 / Math.max(1, Math.ceil(seconds))) - audioBitRate;
    return { videoBitRate: Math.min(Math.round(videoBitRate * sizeShare(size.width * size.height)), room, MOST_VIDEO_BITS), audioBitRate };
}
/** False for an export so long that its rate is lowered to fit the file. At 4K that is a little over three minutes. */
export const keepsFullRate = (size: { width: number; height: number }, seconds: number, limits: EditorExportLimits) =>
    localExportRates('standard', size, seconds, limits).videoBitRate === localExportRates('standard', size, 1, limits).videoBitRate;
/** The size that the export screen opens on. It is one that the phone makes itself, because cloud export costs credits. */
export const openingResolution = (onPhone: readonly LocalExportResolution[], saved: LocalExportResolution | null, hasDetailFor4k: boolean): LocalExportResolution => {
    const wanted = saved ?? (hasDetailFor4k ? '4k' : '1080p');
    return onPhone.includes(wanted) ? wanted : onPhone[onPhone.length - 1];
};
const CLOUD_SIZES: readonly EditorServerExportResolution[] = ['2160p', '1080p', '720p'];
export const cloudSize = (resolution: LocalExportResolution): EditorServerExportResolution => resolution === '4k' ? '2160p' : resolution;
/** The largest size, up to this one, that cloud export takes at this length. It takes 4K for 30 seconds only. */
export const cloudSizeWithin = (resolution: LocalExportResolution, seconds: number): EditorServerExportResolution =>
    CLOUD_SIZES.slice(CLOUD_SIZES.indexOf(cloudSize(resolution))).find(size => seconds <= DURATION_LIMITS[size]) ?? '720p';
export const secondsIn = (timeline: Timeline) => framesIn(timeline) / Math.max(1, timeline.fps);
export const estimatedLocalExportBytes = (timeline: Timeline, quality: LocalExportQuality, size = { width: 1280, height: 720 }, limits = FIRST_EXPORT_LIMITS): number => {
    const seconds = secondsIn(timeline), rates = localExportRates(quality, size, seconds, limits);
    return Math.ceil(seconds * (rates.videoBitRate + rates.audioBitRate) / 8);
};
export const estimatedLocalAudioBytes = (timeline: Timeline) => 44 + Math.ceil(framesIn(timeline) * 48000 / Math.max(1, timeline.fps)) * 4;

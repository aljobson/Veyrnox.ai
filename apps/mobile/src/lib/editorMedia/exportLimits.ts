/**
 * What one video export on this phone may be. The installed app reports these values, so an update that
 * arrives over the air never asks an older build for more than that build can do.
 */
export type EditorExportLimits = { readonly seconds: number; readonly side: number; readonly pixels: number; readonly bytes: number };

/** A build that reports nothing is one from the time when these were the limits. */
export const FIRST_EXPORT_LIMITS: EditorExportLimits = Object.freeze({ seconds: 30, side: 1280, pixels: 1280 * 720, bytes: 25 * 1024 * 1024 });
export const LARGEST_EXPORT_LIMITS: EditorExportLimits = Object.freeze({ seconds: 600, side: 1920, pixels: 1920 * 1080, bytes: 1024 * 1024 * 1024 });
const NAMES = ['seconds', 'side', 'pixels', 'bytes'] as const;

export function parseExportLimits(value: unknown): EditorExportLimits {
    if (!value || typeof value !== 'object') return FIRST_EXPORT_LIMITS;
    const raw = value as Record<string, unknown>;
    if (NAMES.some(name => !Number.isSafeInteger(raw[name]) || Number(raw[name]) < FIRST_EXPORT_LIMITS[name])) return FIRST_EXPORT_LIMITS;
    const at = (name: typeof NAMES[number]) => Math.min(Number(raw[name]), LARGEST_EXPORT_LIMITS[name]);
    return Object.freeze({ seconds: at('seconds'), side: at('side'), pixels: at('pixels'), bytes: at('bytes') });
}

/** Longer exports came together with pictures that go to the video file through memory. */
export const exportsThroughMemory = (limits: EditorExportLimits) => limits.seconds > FIRST_EXPORT_LIMITS.seconds;

export const allowsExportSize = (limits: EditorExportLimits, width: number, height: number) => Number.isSafeInteger(width) && width > 0 && width <= limits.side
    && Number.isSafeInteger(height) && height > 0 && height <= limits.side && width * height <= limits.pixels;

/** The largest size of the same shape that the phone can export. */
export function fitExportSize(size: { readonly width: number; readonly height: number }, limits: EditorExportLimits) {
    const scale = Math.min(1, limits.side / Math.max(size.width, size.height), Math.sqrt(limits.pixels / (size.width * size.height)));
    if (scale === 1) return { width: size.width, height: size.height };
    const even = (value: number) => Math.max(2, Math.floor(value * scale / 2 + 1e-6) * 2);
    return { width: even(size.width), height: even(size.height) };
}

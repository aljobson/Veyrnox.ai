import { allowsExportSize, exportsThroughMemory, FIRST_EXPORT_LIMITS, fitExportSize, LARGEST_EXPORT_LIMITS, parseExportLimits } from '../src/lib/editorMedia/exportLimits';
import { parseCapability } from '../src/lib/editorMedia/protocol';

test('an app from before longer exports keeps the limits that it was built with', () => {
    for (const value of [undefined, null, 'long', [], {}, { ...LARGEST_EXPORT_LIMITS, seconds: '600' }, { ...LARGEST_EXPORT_LIMITS, pixels: 1 }]) {
        expect(parseExportLimits(value)).toBe(FIRST_EXPORT_LIMITS);
    }
    expect(parseCapability(null, true).export).toBe(FIRST_EXPORT_LIMITS);
    expect(exportsThroughMemory(FIRST_EXPORT_LIMITS)).toBe(false);
});

test('a newer app is asked for what it reports, and never for more than this code knows', () => {
    expect(parseExportLimits({ ...LARGEST_EXPORT_LIMITS, seconds: 120 })).toEqual({ ...LARGEST_EXPORT_LIMITS, seconds: 120 });
    expect(parseExportLimits({ seconds: 9_000, side: 9_000, pixels: 90_000_000, bytes: 2 ** 40 })).toEqual(LARGEST_EXPORT_LIMITS);
    expect(exportsThroughMemory(LARGEST_EXPORT_LIMITS)).toBe(true);
});

test('a phone that reports 1080p, an older build or one with little memory, is never asked for 4K', () => {
    const limits = parseExportLimits({ ...LARGEST_EXPORT_LIMITS, side: 1920, pixels: 1920 * 1080 });
    expect(allowsExportSize(limits, 1920, 1080)).toBe(true);
    expect(allowsExportSize(limits, 3840, 2160)).toBe(false);
    for (const [width, height] of [[3840, 2160], [2160, 3840]]) expect(allowsExportSize(LARGEST_EXPORT_LIMITS, width, height)).toBe(true);
});

test('a size that is too large shrinks to the same shape', () => {
    expect(fitExportSize({ width: 1080, height: 1920 }, LARGEST_EXPORT_LIMITS)).toEqual({ width: 1080, height: 1920 });
    expect(fitExportSize({ width: 1080, height: 1920 }, FIRST_EXPORT_LIMITS)).toEqual({ width: 720, height: 1280 });
    for (const size of [{ width: 1080, height: 1350 }, { width: 4320, height: 1080 }, { width: 1080, height: 1080 }, { width: 8640, height: 2160 }, { width: 2160, height: 3840 }]) for (const limits of [FIRST_EXPORT_LIMITS, LARGEST_EXPORT_LIMITS]) {
        const fitted = fitExportSize(size, limits);
        expect(allowsExportSize(limits, fitted.width, fitted.height)).toBe(true);
        expect(Math.abs(fitted.width / fitted.height - size.width / size.height)).toBeLessThan(.02);
        expect([fitted.width % 2, fitted.height % 2]).toEqual([0, 0]);
    }
});

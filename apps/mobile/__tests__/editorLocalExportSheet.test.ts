import { localExportInterruptedState, saveLocalExportToPhotos } from '../src/components/editor/LocalExportSheet';
import { estimatedLocalExportBytes, fittedLocalExportDimensions, keepsFullRate, LOCAL_EXPORT_QUALITY, localExportDimensions, localExportRates, openingResolution, phoneResolutions, selectedLocalExportDimensions,
    type LocalExportQuality } from '../src/lib/editorLocalExportSize';
import { FIRST_EXPORT_LIMITS, fitExportSize, LARGEST_EXPORT_LIMITS } from '../src/lib/editorMedia/exportLimits';
import { validateBeginEncodeRequest } from '../src/lib/editorMedia/protocol';

jest.mock('../src/auth/sessionTask', () => ({ useSessionTask: () => () => ({ current: () => true }) }));

const SHAPES = ['16:9', '9:16', '1:1', '4:5', 'custom:5x8', 'custom:4x1'] as const;

test('uses bounded native export dimensions for every editor canvas', () => {
    expect(localExportDimensions({ aspect_ratio: '16:9', frame_rate: 30 })).toEqual({ width: 1280, height: 720 });
    expect(localExportDimensions({ aspect_ratio: '9:16', frame_rate: 30 })).toEqual({ width: 720, height: 1280 });
    expect(localExportDimensions({ aspect_ratio: '1:1', frame_rate: 30 })).toEqual({ width: 960, height: 960 });
    expect(localExportDimensions({ aspect_ratio: '4:5', frame_rate: 30 })).toEqual({ width: 1024, height: 1280 });
    expect(localExportDimensions({ aspect_ratio: 'custom:5x8', frame_rate: 30 })).toEqual({ width: 800, height: 1280 });
    expect(localExportDimensions({ aspect_ratio: 'custom:4x1', frame_rate: 30 })).toEqual({ width: 1280, height: 320 });
    for (const aspect_ratio of ['16:9', '9:16', '1:1', '4:5', 'custom:5x8', 'custom:4x1'] as const) {
        const size = fittedLocalExportDimensions({ aspect_ratio, frame_rate: 30 });
        expect(size.width % 2).toBe(0); expect(size.height % 2).toBe(0); expect(size.width * size.height).toBeLessThanOrEqual(1280 * 720);
    }
    expect(selectedLocalExportDimensions({ aspect_ratio: '16:9', frame_rate: 30 }, '1080p')).toEqual({ width: 1920, height: 1080 });
    expect(selectedLocalExportDimensions({ aspect_ratio: '9:16', frame_rate: 30 }, '1080p')).toEqual({ width: 1080, height: 1920 });
});

test('a stale session exits the exporting state so close and retry are not left disabled', () => {
    expect(localExportInterruptedState(false, false)).toEqual({ phase: 'error', error: 'stale' });
    expect(localExportInterruptedState(true, true)).toEqual({ phase: 'idle', error: null });
});

test('quality presets produce honest duration-based output estimates', () => {
    const timeline = { fps: 30, video: [{ start: 0, len: 300 }], audio: [], text: [] } as never;
    expect(LOCAL_EXPORT_QUALITY.standard).toEqual({ videoBitRate: 6_000_000, audioBitRate: 192_000 });
    expect(estimatedLocalExportBytes(timeline, 'compact')).toBe(3_910_000);
    expect(estimatedLocalExportBytes(timeline, 'standard')).toBe(7_740_000);
    expect(estimatedLocalExportBytes(timeline, 'high')).toBe(8_320_000);
    for (const aspect_ratio of SHAPES) for (const quality of Object.keys(LOCAL_EXPORT_QUALITY) as LocalExportQuality[]) {
        const size = fittedLocalExportDimensions({ aspect_ratio, frame_rate: 30 }), rates = localExportRates(quality, size, 30, FIRST_EXPORT_LIMITS);
        expect(validateBeginEncodeRequest({ ...size, fps: 30, ...rates, audioArtifactId: `vx-pcm-${quality}` })).toBe(true);
        expect(validateBeginEncodeRequest({ ...size, fps: 30, ...rates, audioArtifactId: `vx-pcm-${quality}`, codec: 'hevc' })).toBe(true);
    }
});

test('a phone that can makes 1080p and 4K itself, in every shape and up to ten minutes', () => {
    expect(phoneResolutions(FIRST_EXPORT_LIMITS)).toEqual(['720p']);
    expect(phoneResolutions({ ...LARGEST_EXPORT_LIMITS, side: 1920, pixels: 1920 * 1080 })).toEqual(['720p', '1080p']);
    expect(phoneResolutions(LARGEST_EXPORT_LIMITS)).toEqual(['720p', '1080p', '4k']);
    for (const resolution of ['1080p', '4k'] as const) for (const aspect_ratio of SHAPES) for (const quality of Object.keys(LOCAL_EXPORT_QUALITY) as LocalExportQuality[]) for (const seconds of [1, 40, 600]) {
        const size = fitExportSize(selectedLocalExportDimensions({ aspect_ratio, frame_rate: 60 }, resolution), LARGEST_EXPORT_LIMITS);
        const rates = localExportRates(quality, size, seconds, LARGEST_EXPORT_LIMITS);
        expect({ aspect_ratio, quality, seconds, ok: validateBeginEncodeRequest({ ...size, fps: 60, frames: seconds * 60, ...rates, audioArtifactId: 'vx-pcm-1' }, LARGEST_EXPORT_LIMITS) })
            .toEqual({ aspect_ratio, quality, seconds, ok: true });
    }
});

test('a larger picture gets more detail, and a very long one still fits its file', () => {
    const hd = { width: 1280, height: 720 }, full = { width: 1920, height: 1080 };
    expect(localExportRates('standard', hd, 60, LARGEST_EXPORT_LIMITS).videoBitRate).toBe(6_000_000);
    expect(localExportRates('standard', full, 60, LARGEST_EXPORT_LIMITS).videoBitRate).toBe(13_500_000);
    // 4K keeps three real choices below the 50 Mbps that the writer takes.
    expect((['compact', 'standard', 'high'] as const).map(quality => localExportRates(quality, { width: 3840, height: 2160 }, 60, LARGEST_EXPORT_LIMITS).videoBitRate / 1_000_000))
        .toEqual([expect.closeTo(19.1, 1), expect.closeTo(38.2, 1), 50]);
    const longest = localExportRates('high', full, 600, LARGEST_EXPORT_LIMITS);
    expect(longest.videoBitRate).toBeLessThan(22_500_000);
    expect((longest.videoBitRate + longest.audioBitRate) * 600 / 8).toBeLessThan(LARGEST_EXPORT_LIMITS.bytes * .91);
});

test('photo saving is permission-gated, exclusive and rejects stale artifacts', async () => {
    const create = jest.fn().mockResolvedValue(undefined);
    const allowed = { requestPermission: jest.fn().mockResolvedValue({ granted: true }), create };
    await expect(saveLocalExportToPhotos('file://export.mp4', () => true, allowed)).resolves.toBe('saved');
    expect(create).toHaveBeenCalledTimes(1);

    create.mockClear();
    await expect(saveLocalExportToPhotos('file://export.mp4', () => true, {
        requestPermission: jest.fn().mockResolvedValue({ granted: false }), create,
    })).resolves.toBe('permission');
    expect(create).not.toHaveBeenCalled();

    let checks = 0;
    await expect(saveLocalExportToPhotos('file://export.mp4', () => ++checks === 1, allowed)).resolves.toBe('stale');
    expect(create).toHaveBeenCalledTimes(1);

    await expect(saveLocalExportToPhotos('file://export.mp4', () => true, {
        requestPermission: jest.fn().mockResolvedValue({ granted: true }), create: jest.fn().mockRejectedValue(new Error('disk full')),
    })).resolves.toBe('failed');
});

test('the export screen opens on the saved size, else 4K for a clip with that detail, else 1080p', () => {
    const all = phoneResolutions(LARGEST_EXPORT_LIMITS);
    expect(openingResolution(all, null, true)).toBe('4k');
    expect(openingResolution(all, null, false)).toBe('1080p');
    expect(openingResolution(all, '720p', true)).toBe('720p');
    expect(openingResolution(all, '4k', false)).toBe('4k');
});

test('it never opens on a size that the phone would have to send to paid cloud export', () => {
    for (const saved of [null, '1080p', '4k'] as const) {
        expect(openingResolution(['720p', '1080p'], saved, true)).toBe('1080p');
        expect(openingResolution(['720p'], saved, true)).toBe('720p');
    }
});

test('a 4K export keeps its full rate for about three minutes', () => {
    const uhd = { width: 3840, height: 2160 };
    expect(keepsFullRate(uhd, 180, LARGEST_EXPORT_LIMITS)).toBe(true);
    expect(keepsFullRate(uhd, 240, LARGEST_EXPORT_LIMITS)).toBe(false);
});

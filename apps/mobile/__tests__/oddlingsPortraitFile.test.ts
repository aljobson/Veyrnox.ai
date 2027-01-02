import { STAGE_LAYERS } from '../../../app/veyrnox/_lib/oddlingStageLayers.js';
import { portraitBytesFor, stageLayerBytes } from '../src/lib/oddlingsPortraitFile';
import { PORTRAIT_BYTES_MAX } from '../src/lib/oddlingsPuppet';
const mockFile = { exists: false, size: 32, arrayBuffer: jest.fn(), delete: jest.fn() };
const mockDownload = jest.fn();
jest.mock('expo-file-system', () => ({
    Paths: { cache: 'cache' }, Directory: class { exists = true; },
    File: Object.assign(function () { return mockFile; }, { downloadFileAsync: (...args: any[]) => mockDownload(...args) }),
}));
const bytes = new Uint8Array(32);
bytes.set(Buffer.from('RIFF')); bytes.set(Buffer.from('WEBP'), 8);
beforeEach(() => {
    jest.clearAllMocks(); mockFile.exists = true; mockFile.size = 32;
    mockFile.arrayBuffer.mockResolvedValue(bytes.buffer); mockDownload.mockResolvedValue(undefined);
});
test('cached valid WebP bytes are reused without downloading', async () => {
    expect(await portraitBytesFor('duchess-volume')).toEqual(bytes); expect(mockDownload).not.toHaveBeenCalled();
});
test('a cache miss only uses the existing portrait download', async () => {
    mockFile.exists = false;
    expect(await portraitBytesFor('duchess-volume')).toEqual(bytes); expect(mockDownload).toHaveBeenCalledTimes(1);
});
test('invalid IDs, oversized files and non-WebP data are refused', async () => {
    expect(await portraitBytesFor('constructor')).toBeNull(); expect(mockFile.arrayBuffer).not.toHaveBeenCalled();
    mockFile.size = PORTRAIT_BYTES_MAX + 1;
    expect(await portraitBytesFor('duchess-volume')).toBeNull(); expect(mockFile.arrayBuffer).not.toHaveBeenCalled();
    mockFile.size = 32; mockFile.arrayBuffer.mockResolvedValue(new Uint8Array(32).buffer);
    expect(await portraitBytesFor('duchess-volume')).toBeNull(); expect(mockFile.delete).toHaveBeenCalledTimes(2);
});
test('a download that breaks off leaves nothing behind, so the next try starts again', async () => {
    mockFile.exists = false;
    mockDownload.mockImplementation(async () => { mockFile.exists = true; throw new Error('offline'); });
    await expect(stageLayerBytes('cloth/goth')).rejects.toThrow('offline'); expect(mockFile.delete).toHaveBeenCalledTimes(1);
});
test('a picture cut short of its own size is refused and deleted', async () => {
    const short = bytes.slice(); new DataView(short.buffer).setUint32(4, 5000, true);
    mockFile.arrayBuffer.mockResolvedValue(short.buffer);
    expect(await stageLayerBytes('cloth/goth')).toBeNull(); expect(mockFile.delete).toHaveBeenCalledTimes(1);
});
test('only a known layer is asked for, at its versioned address', async () => {
    expect(await stageLayerBytes('constructor')).toBeNull(); expect(mockDownload).not.toHaveBeenCalled();
    const layers: [string, { at: number[]; v?: number }][] = Object.entries(STAGE_LAYERS), [asReleased] = layers.find(([, { v }]) => !v)!, [cutAgain] = layers.find(([, { v }]) => v === 2)!;
    mockFile.exists = false; await stageLayerBytes(asReleased); await stageLayerBytes(cutAgain);
    expect(mockDownload.mock.calls.map(([url]) => url)).toEqual([`https://veyrnox.ai/oddlings/stage/v1/${asReleased}.webp`, `https://veyrnox.ai/oddlings/stage/v2/${cutAgain}.webp`]);
});

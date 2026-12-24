import { extractFrames, frameTimes, MAX_CHAT_VIDEO_BYTES, MAX_CHAT_VIDEO_SECONDS, safeFrameCount, validChatVideo } from '../src/lib/chatVideoFrames';

describe('chat video frame attachments', () => {
    test('caps extraction to the four attachment limit and requires room for two frames', () => {
        expect(safeFrameCount(1)).toBe(0);
        expect(safeFrameCount(2)).toBe(2);
        expect(safeFrameCount(99)).toBe(4);
        expect(safeFrameCount(2.5)).toBe(0);
    });

    test('refuses missing, malformed, oversized and unsupported videos', () => {
        expect(validChatVideo(1, 1000, 'video/mp4')).toBe(true);
        expect(validChatVideo(MAX_CHAT_VIDEO_BYTES, MAX_CHAT_VIDEO_SECONDS * 1000, 'video/quicktime')).toBe(true);
        expect(validChatVideo(0, 1000, 'video/mp4')).toBe(false);
        expect(validChatVideo(MAX_CHAT_VIDEO_BYTES + 1, 1000, 'video/mp4')).toBe(false);
        expect(validChatVideo(1, MAX_CHAT_VIDEO_SECONDS * 1000 + 1, 'video/mp4')).toBe(false);
        expect(validChatVideo(1, 1000, 'application/octet-stream')).toBe(false);
        expect(validChatVideo(undefined, 1000, 'video/mp4')).toBe(false);
    });

    test('rejects invalid extraction requests before touching a video', async () => {
        await expect(extractFrames('file:///video.mp4', 1, undefined)).rejects.toThrow('video_unreadable');
        expect(frameTimes(Number.NaN, 4)).toEqual([]);
    });
});

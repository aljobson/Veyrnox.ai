import { Image } from 'expo-image';
import { solidShape } from '../src/lib/pictureShape';

jest.mock('expo-image', () => ({ Image: { loadAsync: jest.fn(), generateThumbhashAsync: jest.fn() } }));
const mockImage = Image as unknown as Record<'loadAsync' | 'generateThumbhashAsync', jest.Mock>;
/** The start of a real picture summary: only the top bit of its third byte says whether the picture has see-through parts. */
const summary = (seeThrough: boolean) => Buffer.from([0xdd, 0xf7, seeThrough ? 0x91 : 0x11, 0x05, 0x40, 0x07]).toString('base64');
beforeEach(() => {
    mockImage.loadAsync.mockReset().mockResolvedValue({ width: 320, height: 180, mediaType: 'image/png' });
    mockImage.generateThumbhashAsync.mockReset().mockResolvedValue(summary(false));
});

test('a photo has a shape without looking any further, and it is read small', async () => {
    mockImage.loadAsync.mockResolvedValue({ width: 320, height: 180, mediaType: 'image/jpeg' });
    await expect(solidShape('file:///a.jpg')).resolves.toEqual({ width: 320, height: 180 });
    expect(mockImage.loadAsync).toHaveBeenCalledWith({ uri: 'file:///a.jpg' }, { maxWidth: 320, maxHeight: 320 });
    expect(mockImage.generateThumbhashAsync).not.toHaveBeenCalled();
});
test('any other picture has one only when no part of it can be seen through', async () => {
    await expect(solidShape('file:///a.png')).resolves.toEqual({ width: 320, height: 180 });
    mockImage.generateThumbhashAsync.mockResolvedValue(summary(true));
    await expect(solidShape('file:///logo.png')).resolves.toBeNull();
    mockImage.generateThumbhashAsync.mockResolvedValue('');
    await expect(solidShape('file:///odd.png')).resolves.toBeNull();
});

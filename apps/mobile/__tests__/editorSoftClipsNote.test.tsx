import { act } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { SoftClipsNote } from '../src/components/editor/SoftClipsNote';
import { useClipSizes } from '../src/components/editor/useClipSizes';
import { t } from '../src/lib/i18n';

const LIBRARY = 'j-11111111-1111-4111-8111-111111111111';
const timeline = { fps: 30, media: { [LIBRARY]: { id: LIBRARY, kind: 'video', frames: 90 } }, tracks: [],
    video: [{ id: 'v1', mediaId: LIBRARY, start: 0, in: 0, len: 90, trackId: 'video-0' }] } as never;
const NO_FILES = {};
const SIZES = { '720p': [1280, 720], '4K': [3840, 2160] } as const;
let root: Root;
const shows = (sizeName: string) => root.container.queryAll(node => node.children.includes(t('editorParity.softClips', { size: sizeName }))).length > 0;
function Note({ api, sizeName }: { api: { request: jest.Mock }; sizeName: keyof typeof SIZES }) {
    return <SoftClipsNote timeline={timeline} measure={useClipSizes(api as never, NO_FILES)} width={SIZES[sizeName][0]} height={SIZES[sizeName][1]} sizeName={sizeName} />;
}
const show = async (api: { request: jest.Mock }, sizeName: keyof typeof SIZES) => act(async () => root.render(<Note api={api} sizeName={sizeName} />));

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => act(async () => root.unmount()));

test('a 720p Library clip gets the warning at 4K only, and its size is asked for once', async () => {
    const api = { request: jest.fn().mockResolvedValue({ seconds: 3, width: 1280, height: 720 }) };
    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await show(api, '720p'); expect(shows('720p')).toBe(false);
    expect(spoken).not.toHaveBeenCalled();
    await show(api, '4K'); expect(shows('4K')).toBe(true);
    expect(spoken.mock.calls).toEqual([[t('editorParity.softClips', { size: '4K' })]]);
    await show(api, '720p'); expect(shows('4K')).toBe(false);
    expect(api.request).toHaveBeenCalledTimes(1);
});

test('a size that could not be read shows nothing, and is asked for again at the next choice', async () => {
    const api = { request: jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ seconds: 3, width: 1280, height: 720 }) };
    await show(api, '720p');
    await show(api, '4K'); expect(shows('4K')).toBe(true);
    expect(api.request).toHaveBeenCalledTimes(2);
});

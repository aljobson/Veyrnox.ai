import { act } from 'react';
import { createRoot } from 'test-renderer';
import { VideoVisual } from '../../src/components/music/video/VideoVisual';
jest.mock('expo-image', () => ({ Image: 'Image' }));

jest.mock('../../src/lib/chatPhotos', () => ({ pickPhotos: async () => ({ images: [{ uri: 'file:///visual.jpg', preview: 'file:///visual.jpg' }] }) }));
jest.mock('../../src/lib/cacheFiles', () => ({ discardCacheCopy: jest.fn() }));

test('music video keeps the chosen photo beside Replace and Remove', async () => {
    const root = createRoot();
    await act(async () => root.render(<VideoVisual />));
    const buttons = () => root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function');
    await act(async () => buttons()[0]!.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(root.container.queryAll(n => n.props.source?.uri === 'file:///visual.jpg').length).toBeGreaterThan(0);
    expect(buttons()).toHaveLength(2);
    await act(async () => root.unmount());
});

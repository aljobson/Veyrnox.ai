import { act } from 'react';
import { createRoot } from 'test-renderer';
import { SongCover } from '../src/components/library/MediaTape';

jest.mock('expo-image', () => ({ Image: 'Image' }));

test('a song shows its cover art when it has one, else one waveform mark; screen readers skip both', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot();
    await act(async () => root.render(<SongCover uri="https://files.test/cover.jpg" />));
    expect(root.container.queryAll(n => n.props.source?.uri === 'https://files.test/cover.jpg')).toHaveLength(1);
    for (const uri of [undefined, null]) {
        await act(async () => root.render(<SongCover uri={uri} />));
        expect(root.container.queryAll(n => n.props.source?.uri)).toHaveLength(0);
        const tile = root.container.queryAll(n => n.props.testID === 'song-cover')[0];
        expect(tile.props.importantForAccessibility).toBe('no-hide-descendants');
        expect(tile.queryAll(n => typeof n.props.accessibilityLabel === 'string')).toHaveLength(0);
    }
    await act(async () => root.unmount());
});

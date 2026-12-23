import { act } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { TitleCard } from '../src/components/cinema/TitleCard';
import { parseTitle } from '../src/lib/cinema';
import { PAGER_STRIP } from '../src/lib/cinemaFeedPaging';
import { t } from '../src/lib/i18n';

jest.mock('../src/components/cinema/CinemaPlayer', () => ({ CinemaPlayer: () => null }));

test('the title text stays clear of the step buttons on the right edge', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const item = parseTitle({ id: '00000001-2222-4222-8222-222222222222', content_type: 'FILM', title: 'A very long film title that wraps', duration_seconds: 600, creator: { display_name: 'Ada' } })!;
    const root: Root = createRoot();
    await act(async () => root.render(<TitleCard item={item} height={340} playing={false} onPlay={jest.fn()} onOpen={jest.fn()} onReport={jest.fn()} />));
    const details = root.container.queryAll(n => n.props.accessibilityHint === t('cinema.opensthetitlepage'))[0];
    const { marginRight } = StyleSheet.flatten(details.props.style) ?? {};
    // The card already has 16 points of padding on that side.
    expect(16 + Number(marginRight ?? 0)).toBeGreaterThanOrEqual(PAGER_STRIP);
    await act(async () => root.unmount());
});

import { act } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { TitleCard } from '../src/components/cinema/TitleCard';
import { parseTitle } from '../src/lib/cinema';
import { CURATED_POSTERS, posterSources } from '../src/lib/cinemaViewer';

jest.mock('../src/components/cinema/CinemaPlayer', () => ({ CinemaPlayer: () => null }));
jest.mock('expo-image', () => ({ Image: (props: any) => jest.requireActual('react').createElement('Image', props) }));

const curatedId = Object.keys(CURATED_POSTERS)[0];
const item = parseTitle({ id: curatedId, content_type: 'FILM', title: 'Swans', duration_seconds: 600, creator: { display_name: 'Ada' } })!;
let root: Root;

async function render(playing: boolean) {
    await act(async () => root.render(<TitleCard item={item} height={700} playing={playing} onPlay={jest.fn()} onOpen={jest.fn()} onReport={jest.fn()} />));
}
const styleOf = (node: any) => StyleSheet.flatten(node.props.style) ?? {};
const posters = () => root.container.queryAll(n => n.type === 'Image' && typeof n.props.source?.uri === 'string');
const shades = () => root.container.queryAll(n => typeof n.type === 'string' && /^rgba\(0,0,0/.test(String(styleOf(n).backgroundColor)));

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('the feed shows the hand-picked poster first, as the rest of Cinema does', async () => {
    await render(false);
    expect(posters()[0].props.source.uri).toBe(posterSources(curatedId)[0]);
});

test('no shade covers the whole poster; only the words sit on one', async () => {
    await render(false);
    expect(shades().length).toBeGreaterThan(0);
    expect(shades().filter(n => styleOf(n).position === 'absolute' && styleOf(n).top === 0 && styleOf(n).bottom === 0)).toHaveLength(0);
});

test('a playing title has no poster and no shade over the video', async () => {
    await render(true);
    expect(posters()).toHaveLength(0);
    expect(shades()).toHaveLength(0);
});

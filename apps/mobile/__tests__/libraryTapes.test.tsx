import { act, type ReactElement } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { LibraryMedia } from '../src/components/library/LibraryMedia';
import { LibraryItem } from '../src/components/LibraryItem';
import { setPreviewsPaused } from '../src/lib/previewMotion';
import { createRowsOnScreen } from '../src/lib/useRowsOnScreen';
import { deleteMessage } from '../src/lib/deleteCreation';
import { ApiError } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import type { VideoThumbnail } from 'expo-video';
import type { Job } from '../src/lib/media';

jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: {} }) }));
let mockReduced = false;
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => mockReduced, useReducedMotionResolved: () => mockReduced }));
const mockPlayer = { play: jest.fn(), muted: false };
jest.mock('expo-video', () => ({
    useVideoPlayer: (_url: string, setup: (player: typeof mockPlayer) => void) => {
        setup(mockPlayer);
        return mockPlayer;
    },
    VideoView: () => null,
}));
jest.mock('expo-image', () => ({ Image: (props: object) => require('react').createElement('Image', props) }));
void [RN.View, RN.Text, RN.Pressable, RN.StyleSheet, RN.Animated];
const job: Job = { job_id: 'a', state: 'succeeded', credits: 3, model_id: 'm', created_at: '2026-10-01', has_asset: true, asset_expires_at: '2099-01-01' };
const link = (mime: string) => ({ kind: 'file' as const, url: 'https://a', mime, expiresAt: null, askedAt: 0 });
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
const render = (element: ReactElement) => act(async () => root.render(element));
const byId = (id: string) => root.container.queryAll(n => n.props.testID === id);

test('a song shows its neutral cover tile and a named 44 pt play control', async () => {
    const toggle = jest.fn();
    await render(<LibraryMedia job={job} kind="audio" link={link('audio/mpeg')} audio={{ playing: false, toggle }} />);
    expect(byId('song-cover')).toHaveLength(1);
    const play = root.container.queryAll(n => n.props.accessibilityLabel === t('cinemaBrowse.play'))[0];
    expect(RN.StyleSheet.flatten(play.props.style)).toMatchObject({ width: 44, height: 44 });
    await act(async () => play.props.onClick({ nativeEvent: {}, stopPropagation() {} }));
    expect(toggle).toHaveBeenCalledTimes(1);
});
const poster = { width: 160, height: 90, requestedTime: 1.5, actualTime: 1.5 } as unknown as VideoThumbnail;
test('visible videos play with or without a poster and respect motion settings', async () => {
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} poster={null} />);
    expect(byId('video-cover')).toHaveLength(1);
    expect(byId('song-cover')).toHaveLength(0);
    expect(byId('library-video-preview')).toHaveLength(0);
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} poster={null} moving />);
    expect(byId('video-cover')).toHaveLength(1);
    expect(byId('library-video-preview')).toHaveLength(1);
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} poster={poster} />);
    expect(byId('video-cover')).toHaveLength(0);
    expect(byId('library-video-preview')).toHaveLength(0);
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} poster={poster} moving />);
    expect(byId('library-video-preview')).toHaveLength(1);
    await act(async () => setPreviewsPaused(true));
    expect(byId('library-video-preview')).toHaveLength(0);
    await act(async () => setPreviewsPaused(false));
    mockReduced = true;
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} poster={poster} moving />);
    expect(byId('library-video-preview')).toHaveLength(0);
    mockReduced = false;
});

test('a failed poster still allows playback of the visible video', async () => {
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} poster={poster} moving />);
    const image = root.container.queryAll(n => n.props.source === poster)[0];
    mockPlayer.play.mockClear();
    await act(async () => image.props.onError());
    expect(byId('video-cover')).toHaveLength(1);
    expect(byId('library-video-preview')).toHaveLength(1);
    expect(mockPlayer.play).not.toHaveBeenCalled();
});

test('a late poster does not restart or hide a playing preview', async () => {
    mockPlayer.play.mockClear();
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} moving />);
    expect(mockPlayer.muted).toBe(true);
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} poster={poster} moving />);
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
});

test.each([{ held: true }, { asset_expires_at: '2000-01-01' }])('a stale video link cannot preview restricted work: %p', async over => {
    await render(<LibraryMedia job={{ ...job, ...over }} kind="video" link={link('video/mp4')} moving />);
    expect(byId('library-video-preview')).toHaveLength(0);
});

test.each([[{ held: true, has_asset: false }], [{ state: 'failed', has_asset: false }]] as const)('held or failed work shows no song tile: %p', async over => {
    await render(<LibraryMedia job={{ ...job, ...over } as Job} kind="audio" />);
    expect(byId('song-cover')).toHaveLength(0);
});
test('the AI label is over a large tile and outside a small one', async () => {
    const label = () => root.container.queryAll(n => n.children.includes(t('libraryCreate.generated')));
    await render(<LibraryMedia job={job} kind="audio" link={link('audio/mpeg')} />);
    expect(label()).toHaveLength(1);
    await render(<LibraryMedia job={job} kind="audio" link={link('audio/mpeg')} labelOutside />);
    expect(label()).toHaveLength(0);
});
test.each([[true, 1], [false, 0]] as const)('a list row prints the AI label only with a file: %p', async (has, count) => {
    const noop = () => {};
    await render(<LibraryItem job={job} retentionKnown now={0} name="Song" kind="audio" grid={false} starred={false} canSchedule={false} canReuse={false}
        media={has ? { link: link('audio/mpeg') } : undefined} onOpen={noop} onStar={noop} onSchedule={noop} onReuse={noop} />);
    expect(root.container.queryAll(n => n.children.includes(t('libraryCreate.generated')))).toHaveLength(count);
});
test.each([true, false])('Delete is a visible button on a finished item only, grid %p', async grid => {
    const noop = () => {}, onDelete = jest.fn();
    const show = (handler?: () => void) => render(<LibraryItem job={job} retentionKnown now={0} name="Song" kind="audio" grid={grid} starred={false} canSchedule={false} canReuse={false}
        onDelete={handler} onOpen={noop} onStar={noop} onSchedule={noop} onReuse={noop} />);
    const button = () => root.container.queryAll(n => n.props.accessibilityLabel === `${t('job.delete')} Song`);
    await show(onDelete);
    await act(async () => button()[0].props.onClick({ nativeEvent: {} }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    await show();
    expect(button()).toHaveLength(0);
});
test('three-across buttons drop their padding and keep 44 pt', async () => {
    const noop = () => {};
    await render(<LibraryItem job={job} retentionKnown now={0} name="Song" kind="video" grid columns={3} starred={false} canSchedule={false} canReuse={false}
        onDelete={noop} onOpen={noop} onStar={noop} onSchedule={noop} onReuse={noop} />);
    const button = root.container.queryAll(n => n.props.accessibilityLabel === `${t('job.delete')} Song`)[0];
    expect(RN.StyleSheet.flatten(button.props.style)).toMatchObject({ minWidth: 44, paddingHorizontal: 0 });
});
test('only rows inside the scroll are on screen', () => {
    const rows = createRowsOnScreen(), at = (y: number, height: number) => ({ nativeEvent: { layout: { x: 0, y, width: 100, height } } }) as any;
    rows.setFocused(true); rows.setActive(true);
    const ids = ['above', 'part', 'in', 'below'];
    [0, 80, 200, 500].forEach((y, n) => rows.onRow(ids[n])(at(y, 80)));
    expect(ids.filter(rows.isMoving)).toEqual([]);
    rows.scroll.onLayout(at(0, 400));
    rows.scroll.onScroll({ nativeEvent: { contentOffset: { x: 0, y: 100 } } } as any);
    expect(ids.filter(rows.isMoving)).toEqual(['part', 'in']);
});
test.each([['used_by_music', 'deleteCreation.usedByMusic'], ['used_by_music_video', 'deleteCreation.usedByMusicVideo']] as const)('%s says why', (code, key) => {
    expect(deleteMessage(new ApiError(409, code))).toBe(t(key));
});
test('a song without cover art is a still deterministic artwork tile keyed by job_id', async () => {
    await render(<LibraryMedia job={job} kind="audio" link={link('audio/mpeg')} moving audio={{ playing: true, toggle() {} }} />);
    const tile = byId('song-cover');
    expect(tile).toHaveLength(1);
    expect(byId('song-cover-artwork')).toHaveLength(1);
    expect(tile[0].queryAll(n => (n.type as unknown) === RN.Animated.View)).toHaveLength(0);
    const first = RN.StyleSheet.flatten(tile[0].props.style);
    await render(<LibraryMedia job={{ ...job, job_id: 'b' }} kind="audio" link={link('audio/mpeg')} />);
    expect(byId('song-cover-artwork')).toHaveLength(1);
    expect(RN.StyleSheet.flatten(byId('song-cover')[0].props.style)).not.toEqual(first);
    await render(<LibraryMedia job={job} kind="audio" link={link('audio/mpeg')} />);
    expect(RN.StyleSheet.flatten(byId('song-cover')[0].props.style)).toEqual(first);
});

import { act, type ReactElement } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { LibraryMedia } from '../src/components/library/LibraryMedia';
import { tapeLook } from '../src/lib/tapeLook';
import { t } from '../src/lib/i18n';
import type { Job } from '../src/lib/media';

jest.mock('expo-image', () => ({ Image: () => null }));
void [RN.View, RN.Text, RN.Pressable, RN.StyleSheet, RN.Animated];
const job: Job = { job_id: 'a', state: 'succeeded', credits: 3, model_id: 'm', created_at: '2026-10-01', has_asset: true, asset_expires_at: '2099-01-01' };
const link = (mime: string) => ({ kind: 'file' as const, url: 'https://a', mime, expiresAt: null });
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
const render = (element: ReactElement) => act(async () => root.render(element));
const byId = (id: string) => root.container.queryAll(n => n.props.testID === id);

test('a song shows its cassette and a named 44 pt play control', async () => {
    const toggle = jest.fn();
    await render(<LibraryMedia job={job} kind="audio" link={link('audio/mpeg')} audio={{ playing: false, toggle }} />);
    expect(byId('song-tape')).toHaveLength(1);
    const play = root.container.queryAll(n => n.props.accessibilityLabel === t('cinemaBrowse.play'))[0];
    expect(RN.StyleSheet.flatten(play.props.style)).toMatchObject({ width: 44, height: 44 });
    await act(async () => play.props.onClick({ nativeEvent: {}, stopPropagation() {} }));
    expect(toggle).toHaveBeenCalledTimes(1);
});
test('a video shows a tape until its frame exists, then the frame beside its spine', async () => {
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} poster={null} />);
    expect(byId('video-tape')).toHaveLength(1);
    await render(<LibraryMedia job={job} kind="video" link={link('video/mp4')} poster={{} as never} />);
    expect(byId('video-tape')).toHaveLength(0);
    expect(byId('video-spine')).toHaveLength(1);
});
test.each([[{ held: true, has_asset: false }], [{ state: 'failed', has_asset: false }]] as const)('held or failed work shows no tape: %p', async over => {
    await render(<LibraryMedia job={{ ...job, ...over } as Job} kind="audio" />);
    expect(byId('song-tape')).toHaveLength(0);
});
test('an id keeps its tape', () => { expect(tapeLook('job-1')).toEqual(tapeLook('job-1')); });

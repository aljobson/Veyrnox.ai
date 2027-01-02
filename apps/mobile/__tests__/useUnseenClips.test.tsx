import { act } from 'react';
import { createRoot } from 'test-renderer';
import { useUnseenClips } from '../src/components/editor/useUnseenClips';
import { emptyTimeline } from '../src/lib/nativeEditorModel';

test('what is covered is worked out again after an edit, and not each time the screen is drawn', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const base = emptyTimeline(), [first] = base.tracks, clip = { start: 0, len: 90, in: 0, mediaId: 'm', volume: 1, transition: 0 };
    const film = { ...base, tracks: [first, { ...first, id: 'video-1' }, ...base.tracks.slice(1)], media: { m: { id: 'm', name: 'm', kind: 'video', frames: 90, hasAudio: false } },
        video: [{ ...clip, id: 'v1', trackId: 'video-0' }, { ...clip, id: 'v2', trackId: 'video-1' }] };
    const drawn: ReturnType<typeof useUnseenClips>[] = [], root = createRoot();
    const Screen = ({ stored }: { stored: unknown }) => { drawn.push(useUnseenClips(stored)); return null; };
    const draw = async (stored: unknown) => { await act(async () => root.render(<Screen stored={stored} />)); return drawn[drawn.length - 1].unseen; };
    await draw(film);
    await act(async () => drawn[0].learn('m', { width: 160, height: 90 }));
    const covered = await draw(film);
    expect(covered).toEqual({ v1: [{ from: 0, to: 90 }] });
    expect(await draw(film)).toBe(covered);
    expect(await draw({ ...film, video: [film.video[0]] })).toEqual({});
    await act(async () => root.unmount());
});

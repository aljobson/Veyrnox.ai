import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useVideoPlayer } from 'expo-video';
import { useLastingLink } from '../components/InlineMedia';
import { subscribeCacheUser } from './appCache';
import type { createAssetLinks } from './libraryMedia';
import { createValueStore } from './valueStore';

type Progress = { position: number; duration: number };
type Playback = Progress & { loaded: string | null; playing: string | null };
const empty: Playback = { loaded: null, playing: null, position: 0, duration: 0 };

const sameMoment = (a: Progress, b: Progress) => a.position === b.position && a.duration === b.duration;
export type LibraryAudio = ReturnType<typeof useLibraryAudio>;

export function useLibraryAudio(links: Pick<ReturnType<typeof createAssetLinks>, 'request'>) {
    const player = useVideoPlayer(null, p => { p.muted = true; p.loop = false; p.timeUpdateEventInterval = 0.5; });
    const [state, setState] = useState<Pick<Playback, 'loaded' | 'playing'>>(empty);
    // Where the song is now. Only the seek bar reads it, so a passing half second does not redraw the Library.
    const [progress] = useState(() => createValueStore<Progress>({ position: 0, duration: 0 }, sameMoment));
    const current = useRef<Playback>(empty);
    const version = useRef(0);
    const atEnd = useRef(false);
    // The creation asked for but not loaded yet, so it can still be stopped.
    const pending = useRef<string | null>(null);
    // Serialize native replacements: a late completion must never overwrite the newer source.
    const replacements = useRef<Promise<void>>(Promise.resolve());
    const { playNewFile, play, pause, seek: moveTo, follow, wanted, failed } = useLastingLink(player, async () => {
        const id = current.current.loaded;
        if (!id) return null;
        const link = await links.request(id, { fresh: true });
        if (link.kind !== 'file') throw new Error(link.kind);
        return link.url;
    });
    const update = useCallback((next: Playback) => {
        const { loaded, playing } = current.current;
        current.current = next;
        progress.set({ position: next.position, duration: next.duration });
        if (loaded !== next.loaded || playing !== next.playing) setState({ loaded: next.loaded, playing: next.playing });
    }, [progress]);
    const clear = useCallback(() => {
        version.current++;
        pending.current = null;
        atEnd.current = false;
        pause();
        update(empty);
    }, [pause, update]);
    useFocusEffect(useCallback(() => clear, [clear]));
    useEffect(() => {
        const app = AppState.addEventListener('change', value => { if (value !== 'active') clear(); });
        const unsubscribe = subscribeCacheUser(() => {
            clear();
            const ticket = version.current;
            replacements.current = replacements.current.then(async () => {
                if (ticket === version.current) await player.replaceAsync(null);
            }).catch(() => {});
        });
        // A player that has lost its file has no length either, so the last one is kept.
        const time = player.addListener('timeUpdate', ({ currentTime }) => {
            if (current.current.loaded) update({ ...current.current, position: follow(currentTime), duration: player.duration || current.current.duration });
        });
        const source = player.addListener('sourceLoad', ({ duration }) => {
            if (current.current.loaded) update({ ...current.current, duration: duration || current.current.duration });
        });
        const ended = player.addListener('playToEnd', () => {
            if (current.current.loaded) {
                atEnd.current = true;
                update({ ...current.current, playing: null, position: player.duration });
            }
        });
        // The phone can pause a song too, for example when headphones are taken out.
        const changed = player.addListener('playingChange', () => {
            const { loaded } = current.current;
            update({ ...current.current, playing: wanted.current ? loaded : null });
        });
        return () => { app.remove(); unsubscribe(); time.remove(); source.remove(); ended.remove(); changed.remove(); clear(); };
    }, [player, clear, follow, update, links, wanted]);

    const seek = useCallback((seconds: number) => {
        if (!current.current.loaded) return;
        const position = Math.min(Math.max(0, seconds), Math.max(0, current.current.duration));
        atEnd.current = false;
        moveTo(position);
        update({ ...current.current, position });
    }, [moveTo, update]);
    const toggle = useCallback(async (id: string) => {
        if (current.current.loaded === id) {
            if (wanted.current) {
                pause();
                update({ ...current.current, playing: null });
            } else {
                if (atEnd.current) seek(0);
                play();
                update({ ...current.current, playing: id });
            }
            return;
        }
        clear();
        pending.current = id;
        const ticket = version.current;
        try {
            const link = await links.request(id);
            if (ticket !== version.current || link.kind !== 'file') return;
            const replace = replacements.current.then(async () => {
                if (ticket !== version.current) return;
                await player.replaceAsync(link.url);
                if (ticket !== version.current) return;
                update({ loaded: id, playing: id, position: 0, duration: player.duration });
                player.muted = false;
                playNewFile(link.askedAt);
            });
            replacements.current = replace.catch(() => {});
            await replace;
        } catch { if (ticket === version.current) clear(); }
    }, [clear, links, pause, play, playNewFile, player, seek, update, wanted]);
    // For a creation that is going away: its row, and with it the pause control, will not be there.
    const stop = useCallback((id: string) => { if (current.current.loaded === id || pending.current === id) clear(); }, [clear]);
    return useMemo(() => ({ loaded: state.loaded, playing: failed ? null : state.playing, progress, toggle, seek, stop }), [state, failed, progress, toggle, seek, stop]);
}

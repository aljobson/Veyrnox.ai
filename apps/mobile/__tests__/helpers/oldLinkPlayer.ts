export const MINUTE_MS = 60_000, LENGTH_S = 180, HELD_S = 11;
const FIRST_FILE_FAILS_MS = 2000, NEW_FILE_FAILS_MS = 3000;
export type Conditions = { stopsAs: 'loading' | 'error'; fileFails: boolean; isOffline: boolean; fileArrives: Promise<void> };

// Follows expo-video 59.0.2. `replaceAsync` resolves even for a file that will not load. The failure comes later, without a length.
// A second `replaceAsync` drops the first, which still resolves. A time that is set during `replaceAsync` is for the new file.
// After the app was away iOS loads a lost file again from the same link.
// Measured, and not in its source: on an old link iOS stays on "loading", and it forgets Play when the file fails.
export function makeOldLinkPlayer(url: string | null, conditions: Conditions) {
    const listeners: Record<string, ((event: any) => void)[]> = {};
    let file: 'coming' | 'works' | 'failing' | 'failed' | 'broken' | 'none' = url ? 'coming' : 'none', at = 0, held = HELD_S, loads = 0, from: number | null = null;
    const emit = (name: string, event: object) => [...(listeners[name] ?? [])].forEach((fn) => fn(event));
    const become = (status: string) => { if (p.status !== status) { p.status = status; emit('statusChange', { status }); } };
    const linkWorks = () => { if (!p.url) return false; const asked = new URL(p.url).searchParams.get('asked'); return !conditions.isOffline && (!asked || Date.now() - Number(asked) < 15 * MINUTE_MS); };
    const settle = () => {
        if (file === 'coming') return;
        const going = p.asked && file === 'works' && (at < held || linkWorks());
        if (file === 'works') become(p.asked && !going ? conditions.stopsAs : 'readyToPlay');
        else become(file === 'failed' || file === 'broken' ? 'error' : file === 'failing' ? 'loading' : p.asked ? 'idle' : 'readyToPlay');
        if (p.playing !== going) { p.playing = going; emit('playingChange', { isPlaying: going }); }
        emit('timeUpdate', { currentTime: file === 'none' ? NaN : p.currentTime });
    };
    const p: any = {
        url, status: 'idle', playing: false, asked: false,
        get duration() { return file === 'broken' || (file === 'works' && p.status !== 'error') ? LENGTH_S : 0; },
        get currentTime() { return file === 'none' || file === 'failing' || file === 'failed' ? 0 : at; }, set currentTime(to: number) { if (from !== null) from = to; else if (file !== 'none') at = to; },
        play: () => { p.asked = true; settle(); }, pause: () => { if (!p.asked) return; p.asked = false; settle(); },
        watch: (seconds: number) => { at = linkWorks() ? at + seconds : Math.min(at + seconds, Math.max(held, at)); settle(); },
        finish: () => { at = LENGTH_S; p.asked = false; emit('playToEnd', {}); settle(); }, dropLoaded: () => { held = 0; become('readyToPlay'); become('loading'); },
        loseFile: () => { become('loading'); file = 'none'; emit('sourceLoad', { duration: undefined }); emit('timeUpdate', { currentTime: NaN }); become('error'); },
        breakFile: () => { file = 'broken'; settle(); }, startLoading: () => { file = 'failing'; settle(); }, reloadFile: () => { file = 'works'; become('loading'); settle(); },
        replaceAsync: async (next: string | null) => {
            const mine = ++loads; from = 0; await conditions.fileArrives; if (mine !== loads) return;
            p.url = next; at = from; from = null; held = 0; file = next ? 'works' : 'none';
            if (!next) { become('idle'); return; }
            if (!conditions.fileFails) { become('loading'); emit('sourceLoad', { duration: LENGTH_S }); settle(); return; }
            file = 'failing'; settle();
            setTimeout(() => { if (mine !== loads) return; file = 'failed'; if (conditions.stopsAs === 'loading') emit('sourceLoad', { duration: undefined }); settle(); }, NEW_FILE_FAILS_MS);
        },
        generateThumbnailsAsync: async () => [{}],
        addListener: (name: string, fn: (event: any) => void) => { (listeners[name] ??= []).push(fn); return { remove: () => { listeners[name] = listeners[name].filter((other) => other !== fn); } }; },
    };
    void conditions.fileArrives.then(() => {
        if (file !== 'coming') return;
        file = conditions.fileFails || !linkWorks() ? 'failing' : 'works';
        if (file === 'works') { settle(); return; }
        p.status = 'loading'; setTimeout(() => { if (p.url === url) { file = 'failed'; if (conditions.stopsAs === 'loading') p.asked = false; settle(); } }, FIRST_FILE_FAILS_MS);
    });
    return p;
}

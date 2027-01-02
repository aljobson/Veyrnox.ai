export const MINUTE_MS = 60_000, LENGTH_S = 180, HELD_S = 11;
/** How the phone and the connection behave in a test. Read each time, so a test can change them on the way. */
export type Conditions = { stopsAs: 'loading' | 'error'; fileFails: boolean; isOffline: boolean; fileArrives: Promise<void> };

// A stand-in for the player of expo-video, with a link that runs out.
// Behaves as the real player was measured to. The first 11 seconds arrive with the page, and anything later needs a link
// under 15 minutes old: without one iOS stops as "loading", Android as "error", and neither starts again by itself.
// While the app is away iOS can drop the file, and the library's own reload then fails on the old link.
// When a new file will not load, iOS refuses it, has no time or length left and then claims to be ready. Android fails a
// moment later and has no length left. A clip that plays to its end reports that time last, and then that it has ended.
// A new player has no file at first. One that will not load takes two seconds to fail, and the page can miss that it was
// loading. iOS then also forgets that it was asked to play. A file that comes with the app has no link to run out.
// A new file takes the place of one that is still on its way, and that one then ends without a word. A time that is set
// while a file is on its way is for that file.
export function makeOldLinkPlayer(url: string | null, now: Conditions) {
    const listeners: Record<string, ((event: any) => void)[]> = {};
    let file: 'coming' | 'works' | 'failing' | 'failed' | 'broken' | 'none' = url ? 'coming' : 'none', at = 0, held = HELD_S, loads = 0, from: number | null = null;
    const emit = (name: string, event: object) => [...(listeners[name] ?? [])].forEach((fn) => fn(event));
    const become = (status: string) => { if (p.status !== status) { p.status = status; emit('statusChange', { status }); } };
    const linkWorks = () => { if (!p.url) return false; const asked = new URL(p.url).searchParams.get('asked'); return !now.isOffline && (!asked || Date.now() - Number(asked) < 15 * MINUTE_MS); };
    const settle = () => {
        if (file === 'coming') return;
        const going = p.asked && file === 'works' && (at < held || linkWorks());
        if (file === 'works') become(p.asked && !going ? now.stopsAs : 'readyToPlay');
        else become(file === 'failed' || file === 'broken' ? 'error' : file === 'failing' ? 'loading' : p.asked ? 'idle' : 'readyToPlay');
        if (p.playing !== going) { p.playing = going; emit('playingChange', { isPlaying: going }); }
        emit('timeUpdate', { currentTime: file === 'none' ? NaN : at });
    };
    const p: any = {
        url, status: 'idle', playing: false, asked: false,
        get duration() { return file === 'broken' || (file === 'works' && p.status !== 'error') ? LENGTH_S : 0; },
        get currentTime() { return file === 'none' ? 0 : at; }, set currentTime(to: number) { if (from !== null) from = to; else if (file !== 'none') at = to; },
        play: () => { p.asked = true; settle(); }, pause: () => { if (!p.asked) return; p.asked = false; settle(); },
        watch: (seconds: number) => { at = linkWorks() ? at + seconds : Math.min(at + seconds, Math.max(held, at)); settle(); },
        finish: () => { at = LENGTH_S; p.asked = false; settle(); emit('playToEnd', {}); }, dropLoaded: () => { held = 0; become('readyToPlay'); become('loading'); },
        loseFile: () => { become('loading'); file = 'none'; emit('sourceLoad', { duration: undefined }); emit('timeUpdate', { currentTime: NaN }); become('error'); },
        breakFile: () => { file = 'broken'; settle(); }, startLoading: () => { file = 'failing'; settle(); }, reloadFile: () => { file = 'works'; become('loading'); settle(); },
        replaceAsync: async (next: string | null) => {
            const mine = ++loads; from = 0; await now.fileArrives; if (mine !== loads) return;
            p.url = next; at = from; from = null; held = 0; file = next ? 'works' : 'none';
            if (!next) { become('idle'); return; }
            if (!now.fileFails) { become('loading'); emit('sourceLoad', { duration: LENGTH_S }); settle(); return; }
            if (now.stopsAs === 'error') { file = 'failing'; settle(); setTimeout(() => { file = 'failed'; settle(); }, 3000); return; }
            file = 'none'; emit('sourceLoad', { duration: undefined }); become('error');
            throw new Error('The new file did not load');
        },
        generateThumbnailsAsync: async () => [{}],
        addListener: (name: string, fn: (event: any) => void) => { (listeners[name] ??= []).push(fn); return { remove: () => { listeners[name] = listeners[name].filter((other) => other !== fn); } }; },
    };
    void now.fileArrives.then(() => {
        if (file !== 'coming') return;
        file = now.fileFails || !linkWorks() ? 'failing' : 'works';
        if (file === 'works') { settle(); return; }
        p.status = 'loading'; setTimeout(() => { if (p.url === url) { file = 'failed'; if (now.stopsAs === 'loading') p.asked = false; settle(); } }, 2000);
    });
    return p;
}

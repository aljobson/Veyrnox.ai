import { bindCacheUser, resetCacheUser, userDocStorage } from '../../src/lib/appCache';
import { boughtWith, loadVideoDraft, loadVideoWords, markDraftPressed, pressedWith, readVideoDraft, readVideoWords, saveVideoDraft, saveVideoWords, type VideoDraft } from '../../src/lib/music/video/drafts';
import { plainT } from '../../src/lib/music/video/text';
import { ID } from '../fixtures/musicVideo';

// MUSIC-VIDEO-FORM-01 on the phone: saved drafts from build 88 (A9), the resolution (S5), the words of each video (A10).
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => {
    class Directory { uri: string; constructor(...parts: any[]) { this.uri = parts.map(p => p.uri ?? p).join('/'); } get exists() { return true; } create() {} list() { return []; } delete() {} }
    class File { uri: string; constructor(...parts: any[]) { this.uri = parts.map(p => p.uri ?? p).join('/'); } get name() { return this.uri; } get exists() { return mockFiles.has(this.uri); }
        create() {} async text() { return mockFiles.get(this.uri); } async write(v: string) { mockFiles.set(this.uri, v); } writeSync(v: string) { mockFiles.set(this.uri, v); } delete() { mockFiles.delete(this.uri); } }
    return { Directory, File, Paths: { cache: 'cache', document: 'docs' } };
});
let n = 0, owner = '';
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 5)); };
beforeEach(async () => { mockFiles.clear(); resetCacheUser(); owner = `form-${++n}`; await bindCacheUser(owner); });

const song = { versionId: ID(5), songId: ID(4), jobId: ID(6), title: 'Salt', singer: null };
// The form exactly as build 88 kept it: no format marker, no resolution, the style's text in the prompt box.
const legacy = (over: Record<string, unknown> = {}) => ({
    song, part: { startMs: 0, lengthSeconds: 15, aspect: '9:16' }, lookId: null, look: '', mvMode: 'story', character: '', lyricGuide: true,
    board: { shots: ['a', 'b'], edited: [true, false] }, templateId: null, ...over,
});
const stored = (draft: unknown) => JSON.stringify({ owner, draft });

test('A9: a saved form whose prompt is a style text becomes that style with an empty prompt', async () => {
    const styleText = plainT('app.music.video.look.neon.text');
    await userDocStorage.set(`music-video-draft.${owner}`, stored(legacy({ look: styleText, lookId: 'neon' })));
    expect(await loadVideoDraft(owner)).toMatchObject({ format: 2, lookId: 'neon', look: '' });
});

test('A9: a saved form with the prompt the person typed stays a prompt', async () => {
    await userDocStorage.set(`music-video-draft.${owner}`, stored(legacy({ look: 'My own words', lookId: 'neon' })));
    expect(await loadVideoDraft(owner)).toMatchObject({ format: 2, lookId: 'neon', look: 'My own words' });
});

test('S5: an older form without a resolution opens as 720p', async () => {
    await userDocStorage.set(`music-video-draft.${owner}`, stored(legacy()));
    expect(await loadVideoDraft(owner)).toMatchObject({ part: { resolution: '720p' } });
});

test('an older press keeps its own key, so the quote it bought still matches the same text', async () => {
    const pressedKey = JSON.stringify([ID(5), 0, 15, '9:16', 'story', '', true, 'mine', ['a', 'b']]);
    await userDocStorage.set(`music-video-draft.${owner}`, stored(legacy({ look: 'mine', pressed: 'quote-old', pressedForm: pressedKey })));
    await loadVideoDraft(owner); await settle();
    const form = { ...legacy({ look: 'mine' }), part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' as const } };
    expect(pressedWith(owner, form as never)).toBe('quote-old');
    expect(readVideoDraft(owner)?.format).toBeUndefined();
});

test('S5: a press of 1080p does not match a quote made for 720p', async () => {
    const draft = { song, part: { startMs: 0, lengthSeconds: 15, aspect: '9:16' as const, resolution: '720p' as const }, lookId: null, look: 'mine', mvMode: 'story' as const, character: '', lyricGuide: true, board: { shots: ['a'], edited: [false] }, templateId: null };
    await markDraftPressed(owner, draft, 'quote-720');
    expect(pressedWith(owner, draft)).toBe('quote-720');
    expect(pressedWith(owner, { ...draft, part: { ...draft.part, resolution: '1080p' } })).toBeNull();
});

test('A10: the words of a video are kept for its redo, after a restart', async () => {
    saveVideoWords(owner, ID(9), { prompt: 'Rain on the bridge', character: 'A tall singer' });
    await settle();
    resetCacheUser(); await bindCacheUser(owner);
    await loadVideoWords(owner);
    expect(readVideoWords(owner, ID(9))).toEqual({ prompt: 'Rain on the bridge', character: 'A tall singer' });
});

test('A10: only the newest 100 videos keep their words', async () => {
    for (let i = 0; i < 101; i++) saveVideoWords(owner, `v${i}`, { prompt: `p${i}`, character: '' });
    expect(readVideoWords(owner, 'v0')).toBeNull();
    expect(readVideoWords(owner, 'v100')).toEqual({ prompt: 'p100', character: '' });
});

const storedWords = async (): Promise<[string, unknown][]> => JSON.parse((await userDocStorage.get(`music-video-words.${owner}`)) ?? '{}').words;
const restart = async () => { await settle(); resetCacheUser(); await bindCacheUser(owner); };

test('A10 regression: after a restart, a save without a load keeps the words of earlier videos', async () => {
    saveVideoWords(owner, ID(1), { prompt: 'First', character: '' }); await restart();
    saveVideoWords(owner, ID(2), { prompt: 'Second', character: 'Singer' }); await restart();
    await loadVideoWords(owner);
    expect(readVideoWords(owner, ID(1))).toEqual({ prompt: 'First', character: '' });
    expect(readVideoWords(owner, ID(2))).toEqual({ prompt: 'Second', character: 'Singer' });
    expect((await storedWords()).map(([id]) => id)).toEqual([ID(1), ID(2)]);
});

test('A10 regression: a load that runs during a save keeps both videos', async () => {
    saveVideoWords(owner, ID(1), { prompt: 'First', character: '' }); await restart();
    saveVideoWords(owner, ID(2), { prompt: 'Second', character: '' });
    const loading = loadVideoWords(owner);
    await loading; await settle();
    await restart(); await loadVideoWords(owner);
    expect(readVideoWords(owner, ID(1))).toEqual({ prompt: 'First', character: '' });
    expect(readVideoWords(owner, ID(2))).toEqual({ prompt: 'Second', character: '' });
});

test('A10 regression: a failed read of the stored list does not overwrite it', async () => {
    saveVideoWords(owner, ID(1), { prompt: 'First', character: '' }); await restart();
    const get = jest.spyOn(userDocStorage, 'get').mockRejectedValueOnce(new Error('read failed'));
    saveVideoWords(owner, ID(2), { prompt: 'Second', character: '' }); await settle();
    get.mockRestore();
    expect((await storedWords()).map(([id]) => id)).toEqual([ID(1)]);
});

test('A10 regression: the new entry wins over a stored entry with the same id, without a duplicate', async () => {
    saveVideoWords(owner, ID(1), { prompt: 'Old', character: '' }); await restart();
    saveVideoWords(owner, ID(1), { prompt: 'New', character: '' }); await restart();
    await loadVideoWords(owner);
    expect(readVideoWords(owner, ID(1))).toEqual({ prompt: 'New', character: '' });
    expect((await storedWords()).map(([id]) => id)).toEqual([ID(1)]);
});

// A press sent by build 88 has no format 2 key: its text is the key, and its style and template are kept beside it.
const sentKey = JSON.stringify([ID(5), 0, 15, '9:16', 'story', '', true, 'mine', ['a', 'b']]);
const sentForm = (over: Record<string, unknown> = {}) => ({ ...legacy({ look: 'mine', ...over }), part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' } }) as unknown as VideoDraft;
const seedSent = () => userDocStorage.set(`music-video-draft.${owner}`, stored(legacy({ look: 'mine', pressed: ID(2), pressedForm: sentKey, bought: ID(3) })));
const restartApp = async () => { await settle(); resetCacheUser(); await bindCacheUser(owner); await loadVideoDraft(owner); };

test('a press sent before format 2 still matches its quote and shows as bought, unchanged, after a restart', async () => {
    await seedSent(); await restartApp();
    expect(pressedWith(owner, sentForm())).toBe(ID(2));
    expect(boughtWith(owner, sentForm())).toBe(ID(3));
    saveVideoDraft(owner, sentForm()); await settle();
    expect(pressedWith(owner, sentForm())).toBe(ID(2));
    await restartApp();
    expect(pressedWith(owner, sentForm())).toBe(ID(2));
    expect(boughtWith(owner, sentForm())).toBe(ID(3));
});

test('changing only the style of a press sent before format 2 is a new form: saved, reloaded, and changed back it matches again', async () => {
    await seedSent(); await restartApp();
    saveVideoDraft(owner, sentForm({ lookId: 'neon' })); await settle();
    expect(pressedWith(owner, sentForm({ lookId: 'neon' }))).toBeNull();
    expect(boughtWith(owner, sentForm({ lookId: 'neon' }))).toBeNull();
    await restartApp();
    expect(pressedWith(owner, sentForm({ lookId: 'neon' }))).toBeNull();
    saveVideoDraft(owner, sentForm()); await settle();
    await restartApp();
    expect(pressedWith(owner, sentForm())).toBe(ID(2));
    expect(boughtWith(owner, sentForm())).toBe(ID(3));
});

test('the style a press was sent with survives several saves: a second style change does not become the press style', async () => {
    await seedSent(); await restartApp();
    saveVideoDraft(owner, sentForm({ lookId: 'neon' })); saveVideoDraft(owner, sentForm({ lookId: 'film' })); await settle();
    await restartApp();
    expect(pressedWith(owner, sentForm({ lookId: 'film' }))).toBeNull();
    expect(pressedWith(owner, sentForm({ lookId: 'neon' }))).toBeNull();
    saveVideoDraft(owner, sentForm()); await settle();
    await restartApp();
    expect(pressedWith(owner, sentForm())).toBe(ID(2));
    expect(boughtWith(owner, sentForm())).toBe(ID(3));
});

test('changing only the template of a press sent before format 2 is a new form, and it is not the bought one', async () => {
    await seedSent(); await restartApp();
    saveVideoDraft(owner, sentForm({ templateId: 'night-drive' })); await settle();
    await restartApp();
    expect(pressedWith(owner, sentForm({ templateId: 'night-drive' }))).toBeNull();
    expect(boughtWith(owner, sentForm({ templateId: 'night-drive' }))).toBeNull();
});

test('a new press on a form sent before format 2 is saved under format 2, and its style is part of the key', async () => {
    await seedSent(); await restartApp();
    await markDraftPressed(owner, sentForm(), ID(7)); await settle();
    await restartApp();
    expect(readVideoDraft(owner)?.format).toBe(2);
    expect(pressedWith(owner, sentForm())).toBe(ID(7));
    expect(pressedWith(owner, sentForm({ lookId: 'neon' }))).toBeNull();
});

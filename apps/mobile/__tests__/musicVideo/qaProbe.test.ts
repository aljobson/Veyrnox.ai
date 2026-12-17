import { bindCacheUser, resetCacheUser, userDocStorage } from '../../src/lib/appCache';
import { boughtWith, loadVideoDraft, pressedWith, saveVideoDraft, type VideoDraft } from '../../src/lib/music/video/drafts';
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

// A press sent by build 88 has no format 2 key: its text is the key, and its style and template are kept beside it.
const sentKey = JSON.stringify([ID(5), 0, 15, '9:16', 'story', '', true, 'mine', ['a', 'b']]);
const sentForm = (over: Record<string, unknown> = {}) => ({ ...legacy({ look: 'mine', ...over }), part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' } }) as unknown as VideoDraft;
const seedSent = () => userDocStorage.set(`music-video-draft.${owner}`, stored(legacy({ look: 'mine', pressed: ID(2), pressedForm: sentKey, bought: ID(3) })));
const restartApp = async () => { await settle(); resetCacheUser(); await bindCacheUser(owner); await loadVideoDraft(owner); };


// QA probes. Each states what SHOULD be true; a red test is a defect.
test('QA C1: after a build 88 press, changing only the quality needs a new quote', async () => {
    await seedSent(); await restartApp();
    const hd = { ...sentForm(), part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '1080p' } } as unknown as VideoDraft;
    expect(pressedWith(owner, hd)).toBeNull();
    expect(boughtWith(owner, hd)).toBeNull();
});
test('QA C1b: the same after a save and a restart', async () => {
    await seedSent(); await restartApp();
    const hd = { ...sentForm(), part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '1080p' } } as unknown as VideoDraft;
    saveVideoDraft(owner, hd); await restartApp();
    expect(boughtWith(owner, hd)).toBeNull();
});
const edited88 = () => userDocStorage.set(`music-video-draft.${owner}`, stored(legacy({ look: 'mine, edited on 88', lookId: 'film', pressed: ID(2), pressedForm: sentKey, bought: ID(3) })));
test('QA C2: text edited on build 88 after the press, style changed, text typed back: never shown as bought', async () => {
    await edited88(); await restartApp();
    expect(boughtWith(owner, sentForm({ look: 'mine, edited on 88', lookId: 'film' }))).toBeNull();
    saveVideoDraft(owner, sentForm({ look: 'mine, edited on 88', lookId: 'neon' })); await restartApp();
    saveVideoDraft(owner, sentForm({ look: 'mine', lookId: 'neon' })); await settle();
    expect(boughtWith(owner, sentForm({ look: 'mine', lookId: 'neon' }))).toBeNull();
});
test('QA C2b: and the form really sent is the one that matches', async () => {
    await edited88(); await restartApp();
    saveVideoDraft(owner, sentForm({ look: 'mine', lookId: 'neon' })); await restartApp();
    saveVideoDraft(owner, sentForm({ look: 'mine', lookId: 'film' })); await settle();
    expect({ neon: boughtWith(owner, sentForm({ look: 'mine', lookId: 'neon' })), film: boughtWith(owner, sentForm({ look: 'mine', lookId: 'film' })) }).toEqual({ neon: null, film: null });
});
test('QA C2c: same with a template', async () => {
    await edited88(); await restartApp();
    saveVideoDraft(owner, sentForm({ look: 'mine, edited on 88', lookId: null, templateId: null })); await restartApp();
    saveVideoDraft(owner, sentForm({ look: 'mine', lookId: null })); await settle();
    expect(boughtWith(owner, sentForm({ look: 'mine', lookId: null }))).toBeNull();
});
test('QA ok: many saves, restarts, style and template, then back', async () => {
    await seedSent(); await restartApp();
    for (const over of [{ lookId: 'neon' }, { templateId: 'night-drive' }, { lookId: 'film', look: 'x' }, { lookId: 'neon' }]) {
        saveVideoDraft(owner, sentForm(over)); await restartApp();
        expect(boughtWith(owner, sentForm(over))).toBeNull(); expect(pressedWith(owner, sentForm(over))).toBeNull();
    }
    saveVideoDraft(owner, sentForm()); await restartApp();
    expect(boughtWith(owner, sentForm())).toBe(ID(3));
});

test.each(['load', 'write'] as const)('a draft %s started in a previous session cannot return after A-B-A', async phase => {
    const key = `music-video-draft.${owner}`;
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(r => { enter = r; });
    const gate = new Promise<void>(r => { release = r; });
    const { set } = userDocStorage;
    const pause = async () => { enter(); await gate; };
    const spy = phase === 'load'
        ? jest.spyOn(userDocStorage, 'get').mockImplementationOnce(async () => { await pause(); return stored(sentForm()); })
        : jest.spyOn(userDocStorage, 'set').mockImplementationOnce(async (k, v) => { await pause(); return set(k, v); });
    const pending = phase === 'load' ? loadVideoDraft(owner) : saveVideoDraft(owner, sentForm());
    await entered;
    spy.mockRestore();
    await bindCacheUser('another-account');
    await bindCacheUser(owner);
    release();
    if (phase === 'load') expect(await pending).toBeNull();
    await settle();
    expect(await userDocStorage.get(key)).toBeNull();
    expect(await loadVideoDraft(owner)).toBeNull();
});

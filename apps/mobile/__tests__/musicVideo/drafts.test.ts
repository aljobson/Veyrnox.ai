import { startingSong } from '../../../../app/veyrnox/_lib/music/video/startingSong.mjs';
import { bindCacheUser, resetCacheUser, userDocStorage } from '../../src/lib/appCache';
import { boughtWith, clearVideoDraft, loadVideoDraft, markDraftBought, markDraftPressed, pressedWith, readRedoDraft, readVideoDraft, redoPressedWith, saveRedoDraft, saveVideoDraft, type VideoDraft } from '../../src/lib/music/video/drafts';
import { ID } from '../fixtures/musicVideo';

const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => {
    class Directory { uri: string; constructor(...parts: any[]) { this.uri = parts.map(p => p.uri ?? p).join('/'); } get exists() { return true; } create() {} list() { return []; } delete() {} }
    class File { uri: string; constructor(...parts: any[]) { this.uri = parts.map(p => p.uri ?? p).join('/'); } get name() { return this.uri; } get exists() { return mockFiles.has(this.uri); }
        create() {} async text() { return mockFiles.get(this.uri); } async write(v: string) { mockFiles.set(this.uri, v); } writeSync(v: string) { mockFiles.set(this.uri, v); } delete() { mockFiles.delete(this.uri); } }
    return { Directory, File, Paths: { cache: 'cache', document: 'docs' } };
});
const draft = (over: Partial<VideoDraft> = {}): VideoDraft => ({ song: { versionId: ID(5), songId: ID(4), jobId: ID(6), title: 'Salt' }, part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' }, lookId: 'neon', look: 'mine', mvMode: 'story', character: '', lyricGuide: true, board: { shots: ['a', 'b'], edited: [true, false] }, ...over });
let n = 0, owner = '';
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 5)); };
beforeEach(async () => { mockFiles.clear(); resetCacheUser(); owner = `draft-${++n}`; await bindCacheUser(owner); });

test('the form comes back after a restart, for its own account only', async () => {
    saveVideoDraft(owner, draft()); await settle();
    resetCacheUser(); await bindCacheUser(owner);
    expect(readVideoDraft(owner)).toBeNull();
    expect(await loadVideoDraft(owner)).toMatchObject({ look: 'mine', board: { shots: ['a', 'b'] } });
    const file = await userDocStorage.get(`music-video-draft.${owner}`);
    await bindCacheUser('intruder');
    await userDocStorage.set('music-video-draft.intruder', file!);
    expect(await loadVideoDraft('intruder')).toBeNull();
});
test('a form knows the quote it was sent with, also after a change that was undone, and that it was bought even when outcomes are gone', async () => {
    await markDraftPressed(owner, draft(), ID(2));
    expect(pressedWith(owner, draft())).toBe(ID(2));
    saveVideoDraft(owner, draft({ look: 'other' }));
    expect(pressedWith(owner, draft({ look: 'other' }))).toBeNull();
    saveVideoDraft(owner, draft());
    expect(pressedWith(owner, draft())).toBe(ID(2));
    expect(pressedWith(owner, draft({ mvMode: 'sing' }))).toBeNull();
    expect(pressedWith(owner, draft({ character: 'lead singer' }))).toBeNull();
    expect(pressedWith(owner, draft({ lyricGuide: false }))).toBeNull();
    await markDraftBought(owner, ID(2), ID(3));
    expect(boughtWith(owner, draft())).toBe(ID(3));
    expect(boughtWith(owner, draft({ board: { shots: ['a', 'c'], edited: [true, true] } }))).toBeNull();
    await settle(); resetCacheUser(); await bindCacheUser(owner);
    expect((await loadVideoDraft(owner))?.bought).toBe(ID(3));
    clearVideoDraft(owner); await settle();
    expect(await loadVideoDraft(owner)).toBeNull();
});
test('the press of another quote does not mark this form as bought', async () => {
    await markDraftPressed(owner, draft(), ID(2));
    await markDraftBought(owner, ID(7), ID(3));
    expect(boughtWith(owner, draft())).toBeNull();
});
test('the file knows the quote before the press may be sent', async () => {
    await markDraftPressed(owner, draft(), ID(2));
    expect((await userDocStorage.get(`music-video-draft.${owner}`))!).toContain(ID(2));
});
test('a form that cannot be kept says so, forgets the quote, and does not hold up the next write', async () => {
    saveVideoDraft(owner, draft()); await settle();
    const set = jest.spyOn(userDocStorage, 'set').mockRejectedValueOnce(new Error('full'));
    await expect(markDraftPressed(owner, draft(), ID(2))).rejects.toThrow('full');
    expect(pressedWith(owner, draft())).toBeNull();
    set.mockRestore();
    await markDraftPressed(owner, draft(), ID(7));
    expect(pressedWith(owner, draft())).toBe(ID(7));
});
test('a form of an account that is gone is not kept, and says so', async () => {
    await bindCacheUser('gone-on');
    await expect(markDraftPressed(owner, draft(), ID(2))).rejects.toThrow();
});
test('a form that was never pressed is not marked as bought', async () => {
    saveVideoDraft(owner, draft()); await markDraftBought(owner, ID(2), ID(3));
    expect(boughtWith(owner, draft())).toBeNull();
});
test('redo text is kept in memory for its video and account', async () => {
    const redo = { chosen: [2, 1], texts: { 1: 'x' }, look: '' };
    saveRedoDraft(owner, ID(9), { ...redo, pressed: ID(2) });
    expect(redoPressedWith(owner, ID(9), { ...redo, chosen: [1, 2] })).toBe(ID(2));
    expect(redoPressedWith(owner, ID(9), { ...redo, look: 'n' })).toBeNull();
    await bindCacheUser('next');
    expect(readRedoDraft('next', ID(9))).toBeNull();
});

test('savedAt round trips, identical saves preserve it, and a later press refreshes it', async () => {
    const first = '2026-12-07T09:00:00.000Z', pressedAt = '2026-12-07T11:00:00.000Z';
    const clock = jest.spyOn(Date.prototype, 'toISOString').mockReturnValue(first);
    saveVideoDraft(owner, draft()); await settle();
    clock.mockReturnValue(pressedAt);
    saveVideoDraft(owner, draft()); await settle();
    expect(readVideoDraft(owner)?.savedAt).toBe(first);
    await markDraftPressed(owner, draft(), ID(2));
    expect(readVideoDraft(owner)?.savedAt).toBe(pressedAt);
    expect(pressedWith(owner, { ...draft(), savedAt: first } as VideoDraft)).toBe(ID(2));
    // Unsuccessful submission never marks the press bought. Restart from the stored file.
    resetCacheUser(); await bindCacheUser(owner);
    const loaded = await loadVideoDraft(owner);
    expect(loaded?.savedAt).toBe(pressedAt); expect(boughtWith(owner, draft())).toBeNull();
    expect(startingSong({ songs: [{ version_id: ID(8), audio_url: `/api/v1/jobs/${ID(7)}/asset`, created_at: '2026-12-07T10:00:00.000Z' }], draft: loaded })?.resumeDraft).toBe(true);
    clock.mockRestore();
});
// m3b-1: the template is part of the form.
test('the template comes back after a restart and is part of what was sent', async () => {
    saveVideoDraft(owner, draft({ templateId: 'night-drive' })); await settle();
    resetCacheUser(); await bindCacheUser(owner);
    expect(await loadVideoDraft(owner)).toMatchObject({ templateId: 'night-drive' });
    await markDraftPressed(owner, draft({ templateId: 'night-drive' }), ID(2));
    expect(pressedWith(owner, draft({ templateId: 'night-drive' }))).toBe(ID(2));
    expect(pressedWith(owner, draft({ templateId: 'spotlight' }))).toBeNull();
    expect(pressedWith(owner, draft({ templateId: null }))).toBeNull();
});
test('an older form loads with no template, and what it was sent with still matches', async () => {
    const old = draft();
    await userDocStorage.set(`music-video-draft.${owner}`, JSON.stringify({ owner, draft: { ...old, pressed: ID(2), pressedForm: JSON.stringify([ID(5), 0, 15, '9:16', 'story', '', true, 'mine', ['a', 'b']]) } }));
    const loaded = await loadVideoDraft(owner);
    expect(loaded).toMatchObject({ templateId: null });
    expect(pressedWith(owner, { ...old, templateId: null })).toBe(ID(2));
});
test('an unknown template in the file is not trusted', async () => {
    await userDocStorage.set(`music-video-draft.${owner}`, JSON.stringify({ owner, draft: { ...draft(), templateId: 'made-up' } }));
    expect(await loadVideoDraft(owner)).toMatchObject({ templateId: null });
});

test('a purchase awaiting a cached draft cannot restore it across overlapping A to B to A switches', async () => {
    await markDraftPressed(owner, draft(), ID(2));
    const purchase = markDraftBought(owner, ID(2), ID(3));
    // Both binds adopt their account synchronously before their first cache clear finishes.
    const away = bindCacheUser('other');
    const back = bindCacheUser(owner);
    await Promise.all([away, back, purchase]);
    expect(readVideoDraft(owner)).toBeNull();
    expect((await loadVideoDraft(owner))?.bought).toBeUndefined();
});

test('a purchase cannot replace a newer press made while its draft was loading', async () => {
    await markDraftPressed(owner, draft(), ID(2));
    const purchase = markDraftBought(owner, ID(2), ID(3));
    const next = draft({ look: 'new' });
    await Promise.all([purchase, markDraftPressed(owner, next, ID(4))]);
    expect(pressedWith(owner, next)).toBe(ID(4));
    expect(readVideoDraft(owner)?.bought).toBeUndefined();
});

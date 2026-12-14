import { bindCacheUser, resetCacheUser, sweepUserDocs, userDocStorage, wipeCache } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { eraseProjectSyncChoices, projectSync, setProjectSync, subscribeProjectSync } from '../src/lib/projectSyncPreference';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const P = '33333333-3333-4333-8333-333333333333', Q = '44444444-4444-4444-8444-444444444444';
const plain = `editor.cloud-sync.v1:${P}`, own = (owner: string, project = P) => `editor.cloud-sync.v2:${owner}.${project}`;
const cache = createCache(createMemoryStorage());
const signIn = (user: string) => bindCacheUser(user, cache, createMemoryStorage());
const clear = async () => { for (const key of await userDocStorage.keys()) await userDocStorage.remove(key); };

beforeEach(async () => { resetCacheUser(); await clear(); await signIn(A); });
afterEach(async () => { jest.restoreAllMocks(); await clear(); resetCacheUser(); });

test('a project without a record syncs, and a choice is kept per account and project', async () => {
    expect(await projectSync(P)).toBe('on');
    await setProjectSync(P, false);
    expect(await projectSync(P)).toBe('off'); expect(await projectSync(Q)).toBe('on');
    expect(JSON.parse((await userDocStorage.get(own(A)))!)).toEqual({ owner: A, projectId: P, mode: 'local-only' });
    await setProjectSync(P, true); expect(await projectSync(P)).toBe('on');
});
test.each([
    ['a restart', async () => { resetCacheUser(); }],
    ['an ended session', async () => { await wipeCache(cache, userDocStorage, 'expired'); }],
    ['another person signing in between', async () => { await wipeCache(cache, userDocStorage, 'expired'); await signIn(B); expect(await projectSync(P)).toBe('on'); await wipeCache(cache); }],
    ['a chosen sign-out', async () => { await wipeCache(cache, userDocStorage, 'signout'); }],
])('the choice is still there after %s', async (_name, between) => {
    await setProjectSync(P, false); await between(); await signIn(A);
    expect(await projectSync(P)).toBe('off');
});
test('a plain record counts for everyone until that person chooses, and is never removed', async () => {
    await userDocStorage.set(plain, 'local-only');
    resetCacheUser(); await signIn(A); expect(await projectSync(P)).toBe('off');
    resetCacheUser(); await signIn(B); expect(await projectSync(P)).toBe('off');
    await setProjectSync(P, true); expect(await projectSync(P)).toBe('on');
    resetCacheUser(); await signIn(A); expect(await projectSync(P)).toBe('off');
    expect(await userDocStorage.get(plain)).toBe('local-only');
});
test.each(['', '{', 'null', '{}', JSON.stringify({ owner: B, projectId: P, mode: 'sync' }), JSON.stringify({ owner: A, projectId: Q, mode: 'sync' }), JSON.stringify({ owner: A, projectId: P, mode: 'other' })])('a record that cannot be used reads as unknown and is kept: %s', async raw => {
    await userDocStorage.set(own(A), raw); resetCacheUser(); await signIn(A);
    expect(await projectSync(P)).toBe('unknown'); expect(await userDocStorage.get(own(A))).toBe(raw);
});
test('a choice replaces only the unusable record of the person who makes it', async () => {
    await userDocStorage.set(own(A), ''); await userDocStorage.set(own(B), JSON.stringify({ owner: B, projectId: P, mode: 'local-only' })); await userDocStorage.set(plain, 'local-only');
    expect(await projectSync(P)).toBe('unknown');
    await setProjectSync(P, true); expect(await projectSync(P)).toBe('on');
    resetCacheUser(); await signIn(B); expect(await projectSync(P)).toBe('off');
    expect(await userDocStorage.get(plain)).toBe('local-only');
});
test('an unusable plain record, a failed read and no account read as unknown', async () => {
    await userDocStorage.set(plain, ''); expect(await projectSync(P)).toBe('unknown');
    await userDocStorage.remove(plain);
    const get = jest.spyOn(userDocStorage, 'get').mockRejectedValueOnce(new Error('disk')); expect(await projectSync(P)).toBe('unknown'); get.mockRestore();
    resetCacheUser(); expect(await projectSync(P)).toBe('unknown');
    await expect(setProjectSync(P, false)).rejects.toThrow('no_account');
});
test('an account change during a read or a write drops the result', async () => {
    let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
    jest.spyOn(userDocStorage, 'get').mockImplementationOnce(async () => { await held; return null; });
    const read = projectSync(P); resetCacheUser(); release(); expect(await read).toBe('unknown');
    await signIn(A); const heard = jest.fn(), stop = subscribeProjectSync(heard);
    const write = setProjectSync(P, false); resetCacheUser(); await expect(write).rejects.toThrow('account_changed');
    expect(heard).not.toHaveBeenCalled(); stop();
});
test('listeners hear a change, and a failed write as unknown', async () => {
    const heard = jest.fn(), stop = subscribeProjectSync(heard);
    await setProjectSync(P, false); expect(heard).toHaveBeenLastCalledWith(P, 'off');
    jest.spyOn(userDocStorage, 'set').mockRejectedValueOnce(new Error('disk'));
    await expect(setProjectSync(P, true)).rejects.toThrow('disk'); expect(heard).toHaveBeenLastCalledWith(P, 'unknown'); stop();
});
test('removing one account\'s choices leaves every other record', async () => {
    await setProjectSync(P, false); await setProjectSync(Q, false); await userDocStorage.set(plain, 'local-only');
    resetCacheUser(); await signIn(B); await setProjectSync(P, false);
    await eraseProjectSyncChoices(A);
    expect((await userDocStorage.keys()).sort()).toEqual([plain, own(B)].sort());
    await eraseProjectSyncChoices(''); expect(await userDocStorage.keys()).toHaveLength(2);
});
test('clean-up keeps exactly the two choice keys and still removes everything else', async () => {
    const others = ['editor.draft.v1:x', 'editor.cloud-sync.v1:', `${plain}.more`, `editor.cloud-sync.v2:${A}`, `x.${plain}`, `editor.cloud-sync.v3:${A}.${P}`];
    const fill = async () => { for (const key of [...others, plain, own(B)]) await userDocStorage.set(key, 'text'); };
    await fill(); await sweepUserDocs(A); expect((await userDocStorage.keys()).sort()).toEqual([plain, own(B)].sort());
    await fill(); await wipeCache(cache); expect((await userDocStorage.keys()).sort()).toEqual([plain, own(B)].sort());
});

let mockUser = 'owner';
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockUser }));
import { forgetEditorMediaAddress, resolveEditorMediaSource } from '../src/lib/editorPreview';

const job = '11111111-2222-4333-8444-555555555555', other = '21111111-2222-4333-8444-555555555555';
const answer = (n: number, expires_in: unknown = 900) => ({ url: `https://assets.example/${n}.mp4`, mime_type: 'video/mp4', expires_in });
const clip = (id = job) => ({ id: `j-${id}`, kind: 'video' as const });
let now = 1_000_000;
beforeEach(() => { mockUser = `owner-${Math.random()}`; jest.spyOn(Date, 'now').mockImplementation(() => now); });
afterEach(() => jest.restoreAllMocks());
function server(expires?: unknown) { let n = 0; return jest.fn(async () => answer(++n, expires)); }

test('a clip that appears again uses the address it already has', async () => {
    const request = server();
    const first = await resolveEditorMediaSource({ request } as any, clip());
    expect(await resolveEditorMediaSource({ request } as any, clip())).toEqual(first);
    expect(request).toHaveBeenCalledTimes(1);
    await resolveEditorMediaSource({ request } as any, clip(other));
    expect(request).toHaveBeenCalledTimes(2);
});
test('an address past half its life is asked for again, so a clip never opens with one about to end', async () => {
    const request = server();
    await resolveEditorMediaSource({ request } as any, clip());
    now += 449_000; await resolveEditorMediaSource({ request } as any, clip());
    expect(request).toHaveBeenCalledTimes(1);
    now += 2_000; await resolveEditorMediaSource({ request } as any, clip());
    expect(request).toHaveBeenCalledTimes(2);
});
test('an address that would not play is forgotten', async () => {
    const request = server();
    const first = await resolveEditorMediaSource({ request } as any, clip());
    forgetEditorMediaAddress(first!.uri);
    expect((await resolveEditorMediaSource({ request } as any, clip()))!.uri).not.toBe(first!.uri);
});
test('another account never gets it, and an answer with no lifetime is not kept', async () => {
    const request = server();
    await resolveEditorMediaSource({ request } as any, clip());
    mockUser = `someone-else-${Math.random()}`;
    await resolveEditorMediaSource({ request } as any, clip());
    expect(request).toHaveBeenCalledTimes(2);
    for (const lifetime of [undefined, 0, -5, 'soon', NaN]) {
        const unknown = jest.fn(async () => ({ ...answer(1), expires_in: lifetime }));
        mockUser = `user-${Math.random()}`;
        await resolveEditorMediaSource({ request: unknown } as any, clip()); await resolveEditorMediaSource({ request: unknown } as any, clip());
        expect(unknown).toHaveBeenCalledTimes(2);
    }
});
test('a refused or wrong answer is not remembered', async () => {
    const request = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ...answer(1), mime_type: 'image/png' }).mockResolvedValue(answer(2));
    await expect(resolveEditorMediaSource({ request } as any, clip())).rejects.toThrow('offline');
    expect(await resolveEditorMediaSource({ request } as any, clip())).toBeNull();
    expect((await resolveEditorMediaSource({ request } as any, clip()))!.uri).toBe('https://assets.example/2.mp4');
});

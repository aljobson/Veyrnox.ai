import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { AiSongsStream } from '../src/components/cinema/AiSongsStream';
import { t } from '../src/lib/i18n';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const track = { slug: 'one', title: 'One', display_name: 'Ada' };
const originalFetch = globalThis.fetch;
let root: Root;
const text = (value: string) => root.container.queryAll(n => n.children.includes(value));

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ playlists: [{ genre: 'rnb-soul', tracks: [track] }] }) })) as never;
    root = createRoot();
    await act(async () => root.render(<AiSongsStream />));
});
afterEach(async () => { await act(async () => root.unmount()); globalThis.fetch = originalFetch; });

test('a playlist is headed by its genre name, not its code', () => {
    expect(text(t('musicPublic.genre.rnb-soul')).length).toBeGreaterThan(0);
    expect(text('rnb-soul')).toHaveLength(0);
});

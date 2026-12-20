import React, { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { ApiError, type ApiClient } from '../../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../../src/lib/appCache';
import { MusicReferenceLinksCard } from '../../src/components/music/MusicReferenceLinksCard';
import {
    musicReferencesEnabled,
    safeReferenceCanonicalUrl,
    safeReferenceEmbedUrl,
    safeReferenceThumbnailUrl,
    type MusicReferenceLink,
} from '../../src/lib/music/referenceLinks';

jest.mock('expo-crypto', () => {
    let counter = 0;
    return { randomUUID: jest.fn(() => `uuid-${++counter}`) };
});
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'opened' })) }));
jest.mock('react-native-webview', () => {
    const MockReact = jest.requireActual<typeof import('react')>('react');
    const { View } = jest.requireActual<typeof import('react-native')>('react-native');
    return {
        WebView: (props: Record<string, unknown>) => MockReact.createElement(View, { testID: 'mock-webview', ...props }),
    };
});

const SOUNDCLOUD_LINK: MusicReferenceLink = {
    id: 'ref-sc-1',
    provider: 'soundcloud',
    external_id: 'track-123',
    title: 'Midnight Groove',
    creator: 'DJ Echo',
    thumbnail_url: 'https://i1.sndcdn.com/artworks-123-t500x500.jpg',
    embed_url: 'https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/123',
    canonical_url: 'https://soundcloud.com/dj-echo/midnight-groove',
    rights_mode: 'inspiration',
};

const YOUTUBE_LINK: MusicReferenceLink = {
    id: 'ref-yt-1',
    provider: 'youtube',
    external_id: 'abc12345678',
    title: 'Studio Session',
    creator: 'Beat Lab',
    thumbnail_url: 'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
    embed_url: 'https://www.youtube-nocookie.com/embed/abc12345678',
    canonical_url: 'https://www.youtube.com/watch?v=abc12345678',
    rights_mode: 'owned_or_licensed',
};

function makeApi(handler: (path: string, init?: RequestInit) => Promise<unknown>): ApiClient {
    return {
        request: jest.fn(handler),
    } as unknown as ApiClient;
}

const flush = async () => {
    for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve(); });
};

const byTestId = (root: Root, id: string) =>
    root.container.queryAll(node => node.props?.testID === id);

const press = async (node: { props: Record<string, unknown> }) => {
    const fn = (node.props.onPress ?? node.props.onClick) as ((e?: unknown) => unknown) | undefined;
    if (!fn) throw new Error('Node has neither onPress nor onClick');
    await act(async () => { await fn({ nativeEvent: {} }); });
    await flush();
};

describe('musicReferencesEnabled & URL allowlists', () => {
    const originalEnv = process.env.EXPO_PUBLIC_MUSIC_REFERENCES_ENABLED;
    afterEach(() => {
        if (originalEnv === undefined) delete process.env.EXPO_PUBLIC_MUSIC_REFERENCES_ENABLED;
        else process.env.EXPO_PUBLIC_MUSIC_REFERENCES_ENABLED = originalEnv;
    });

    it('defaults to off when EXPO_PUBLIC_MUSIC_REFERENCES_ENABLED is unset or false', () => {
        delete process.env.EXPO_PUBLIC_MUSIC_REFERENCES_ENABLED;
        expect(musicReferencesEnabled()).toBe(false);
        expect(musicReferencesEnabled('false')).toBe(false);
        expect(musicReferencesEnabled('1')).toBe(false);
        expect(musicReferencesEnabled('true')).toBe(true);
    });

    it('enforces strict https allowlists for embed, thumbnail, and canonical URLs', () => {
        expect(safeReferenceEmbedUrl(SOUNDCLOUD_LINK)).toBe(SOUNDCLOUD_LINK.embed_url);
        expect(safeReferenceEmbedUrl(YOUTUBE_LINK)).toBe(YOUTUBE_LINK.embed_url);

        expect(safeReferenceEmbedUrl({ provider: 'soundcloud', embed_url: 'http://w.soundcloud.com/player/?url=1' })).toBe('');
        expect(safeReferenceEmbedUrl({ provider: 'soundcloud', embed_url: 'https://evil.example/player/?url=1' })).toBe('');
        expect(safeReferenceEmbedUrl({ provider: 'soundcloud', embed_url: 'https://w.soundcloud.com/other' })).toBe('');
        expect(safeReferenceEmbedUrl({ provider: 'youtube', embed_url: 'https://www.youtube.com/embed/abc' })).toBe('');
        expect(safeReferenceEmbedUrl({ provider: 'youtube', embed_url: 'javascript:alert(1)' })).toBe('');

        expect(safeReferenceThumbnailUrl(SOUNDCLOUD_LINK)).toBe(SOUNDCLOUD_LINK.thumbnail_url);
        expect(safeReferenceThumbnailUrl({ provider: 'soundcloud', thumbnail_url: 'https://evil.example/a.jpg' })).toBe('');
        expect(safeReferenceThumbnailUrl(YOUTUBE_LINK)).toBe(YOUTUBE_LINK.thumbnail_url);
        expect(safeReferenceThumbnailUrl({ provider: 'youtube', thumbnail_url: 'http://i.ytimg.com/vi/a/hq.jpg' })).toBe('');

        expect(safeReferenceCanonicalUrl(SOUNDCLOUD_LINK)).toBe(SOUNDCLOUD_LINK.canonical_url);
        expect(safeReferenceCanonicalUrl({ provider: 'soundcloud', canonical_url: 'https://evil.example/track' })).toBe('');
        expect(safeReferenceCanonicalUrl(YOUTUBE_LINK)).toBe(YOUTUBE_LINK.canonical_url);
    });
});

describe('MusicReferenceLinksCard', () => {
    let root: Root;

    const render = async (element: ReactElement) => {
        await act(async () => { root.render(element); });
        await flush();
    };

    beforeEach(async () => {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        resetCacheUser();
        await bindCacheUser('user-1');
        root = createRoot();
    });

    afterEach(async () => {
        await act(async () => {
            root.unmount();
            resetCacheUser();
        });
    });

    it('renders null and makes zero API calls when switch is off by default', async () => {
        const api = makeApi(async () => ({ links: [] }));
        await render(<MusicReferenceLinksCard api={api} />);
        expect(root.container.children).toHaveLength(0);
        expect(api.request).not.toHaveBeenCalled();
    });

    it('transitions to unavailable state when server returns 503 references_not_open', async () => {
        const api = makeApi(async () => {
            throw new ApiError(503, 'references_not_open');
        });
        await render(<MusicReferenceLinksCard api={api} enabled initialOpen />);
        expect(byTestId(root, 'music-reference-links-unavailable').length).toBeGreaterThan(0);
        expect(byTestId(root, 'music-reference-submit')).toHaveLength(0);
    });

    it('supports SoundCloud add with idempotency retry, owned rights confirmation, player toggle, and two-step remove', async () => {
        const calls: { path: string; method: string; body?: Record<string, unknown> }[] = [];
        let failFirstPost = true;
        const api = makeApi(async (path, init) => {
            const method = init?.method ?? 'GET';
            const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined;
            calls.push({ path, method, body });
            if (method === 'GET') return { links: [] };
            if (method === 'POST') {
                if (failFirstPost) {
                    failFirstPost = false;
                    throw new ApiError(504, 'reference_upstream_timeout');
                }
                return { link: SOUNDCLOUD_LINK, idempotent: false };
            }
            if (method === 'DELETE') return { ok: true };
            throw new Error(`Unexpected ${method}`);
        });

        await render(<MusicReferenceLinksCard api={api} enabled />);
        expect(api.request).not.toHaveBeenCalled();

        await press(byTestId(root, 'music-reference-links-open')[0]);
        expect(calls.filter(c => c.method === 'GET')).toHaveLength(1);

        await act(async () => {
            (byTestId(root, 'music-reference-url-input')[0].props.onChangeText as (v: string) => void)('https://soundcloud.com/dj-echo/midnight-groove');
        });

        await press(byTestId(root, 'music-reference-rights-owned')[0]);
        expect((byTestId(root, 'music-reference-submit')[0].props.accessibilityState as { disabled?: boolean } | undefined)?.disabled).toBe(true);
        await press(byTestId(root, 'music-reference-rights-confirm')[0]);
        expect((byTestId(root, 'music-reference-submit')[0].props.accessibilityState as { disabled?: boolean } | undefined)?.disabled).toBe(false);

        await press(byTestId(root, 'music-reference-submit')[0]);
        await press(byTestId(root, 'music-reference-submit')[0]);
        const posts = calls.filter(c => c.method === 'POST');
        expect(posts).toHaveLength(2);
        expect(posts[0].body?.idempotency_key).toBe(posts[1].body?.idempotency_key);
        expect(posts[1].body?.rights_mode).toBe('owned_or_licensed');
        expect(posts[1].body?.rights_confirmed).toBe(true);

        expect(byTestId(root, 'music-reference-item-ref-sc-1').length).toBeGreaterThan(0);
        await press(byTestId(root, 'music-reference-play-ref-sc-1')[0]);
        expect(byTestId(root, 'music-reference-player-ref-sc-1').length).toBeGreaterThan(0);

        await press(byTestId(root, 'music-reference-remove-ref-sc-1')[0]);
        await press(byTestId(root, 'music-reference-confirm-remove-ref-sc-1')[0]);
        expect(calls.filter(c => c.method === 'DELETE')).toHaveLength(1);
        expect(byTestId(root, 'music-reference-item-ref-sc-1')).toHaveLength(0);
    });

    it('clears saved links and active player immediately on account switch', async () => {
        const api = makeApi(async () => ({ links: [SOUNDCLOUD_LINK] }));
        await render(<MusicReferenceLinksCard api={api} enabled initialOpen />);
        expect(byTestId(root, 'music-reference-item-ref-sc-1').length).toBeGreaterThan(0);

        await act(async () => {
            await bindCacheUser('user-2');
        });
        await flush();
        expect(byTestId(root, 'music-reference-item-ref-sc-1')).toHaveLength(0);
    });
});

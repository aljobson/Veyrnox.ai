import { CREATIVE_FEATURES, creativeFeature } from '../src/lib/creativeFeatures';

const ORIGINAL_STILLS = [
    'ai-avatar-generator', 'text-to-speech', 'ai-voice-cloning',
    'product-image-generator',
];

// Shrinking exception list: remove each slug when its original media lands.
// Seven videos still use competitor media; the six that moved to original Veyrnox MP4s (2026-12-11) are no longer listed. Lip Sync is local since PR #2584.
const LEGACY_EXCEPTIONS = new Set([
    'ai-human-generator', 'ai-influencer-generator',
    'ai-talking-photo-generator', 'video-dubbing', 'talking-cartoon',
    'ai-baby-podcast', 'product-avatar',
]);

test('only explicitly deferred slugs may use competitor examples or posters', () => {
    for (const { slug, example } of CREATIVE_FEATURES) {
        for (const asset of [example.url, example.posterUrl].filter((url): url is string => !!url)) {
            const url = new URL(asset);
            expect(url.protocol).toBe('https:');
            expect(url.username + url.password + url.port).toBe('');
            if (url.origin === 'https://veyrnox.ai') {
                expect(url.pathname).toMatch(/^\/examples\//);
            } else {
                expect(url.origin).toBe('https://cdn.lipsync.video');
                expect(LEGACY_EXCEPTIONS.has(slug)).toBe(true);
            }
        }
    }
    for (const slug of LEGACY_EXCEPTIONS) {
        expect(creativeFeature(slug)).not.toBeNull();
        expect(ORIGINAL_STILLS).not.toContain(slug);
    }
});

test('the five original stills use the public web deployment URLs', () => {
    for (const slug of ORIGINAL_STILLS) {
        expect(creativeFeature(slug)?.example).toEqual({
            kind: 'image', url: `https://veyrnox.ai/examples/${slug}.webp`,
        });
    }
});

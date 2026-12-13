import en from '../src/lib/i18n/messages/en';
import { CREATIVE_FEATURES, CREATIVE_FEATURE_GROUPS, creativeFeature, examplePlaysOn } from '../src/lib/creativeFeatures';
import { compatibleCreativeFeatures, creativeFeatureHref, creativeReuseHref, creativeReuseTargetHref, kindForMime, readCreativeReuse } from '../src/lib/creativeReuse';
declare const require: (id: string) => any;
declare const __dirname: string;
const { readFileSync } = require('fs') as { readFileSync: (path: string, encoding: 'utf8') => string };
const { join } = require('path') as { join: (...parts: string[]) => string };

describe('guided creative feature registry', () => {
    test('contains every website workflow exactly once in website order', () => {
        const expected = ['ai-avatar-generator', 'talking-avatar', 'ai-human-generator', 'ai-influencer-generator', 'text-to-speech', 'ai-voice-cloning', 'lip-sync', 'ai-talking-photo-generator', 'singing-photo', 'avatar-dialogue', 'video-dubbing', 'talking-cartoon', 'talking-animals', 'ai-baby-podcast', 'ai-ad-clone', 'product-avatar', 'product-video-generator', 'product-image-generator'];
        expect(CREATIVE_FEATURES.map((feature) => feature.slug)).toEqual(expected);
        expect(new Set(expected).size).toBe(18);
        expect(CREATIVE_FEATURE_GROUPS).toEqual(['Avatars', 'Voice', 'Performance', 'Characters', 'Commerce']);
    });

    test('every workflow has a live handoff contract and working example', () => {
        for (const feature of CREATIVE_FEATURES) {
            expect(feature.model).toMatch(/^[a-z0-9][a-z0-9.-]+$/);
            expect(feature.steps).toHaveLength(3);
            expect(feature.example.url).toMatch(/^https:\/\/(cdn\.lipsync\.video|veyrnox\.ai\/examples)\//);
            if (feature.example.kind === 'video') expect(feature.example.posterUrl).toMatch(/^https:\/\/(cdn\.lipsync\.video|veyrnox\.ai\/examples)\//);
            expect('sourceUrl' in feature.example).toBe(false);
            expect(creativeFeature(feature.slug)).toBe(feature);
        }
        expect(creativeFeature('text-to-speech')?.model).toBe('inworld-tts');
    });

    test.each([
        ['ai-human-generator', 'AI Human Generator', 'nano-banana-pro-edit-grsai'],
        ['ai-influencer-generator', 'AI Influencer Generator', 'nano-banana-pro-edit-grsai'],
        ['avatar-dialogue', 'Avatar Dialogue', 'kling-avatar-v2'],
        ['talking-cartoon', 'Talking Cartoon', 'kling-avatar-v2'],
        ['talking-animals', 'Talking Animals', 'kling-avatar-v2'],
        ['ai-baby-podcast', 'AI Baby Podcast', 'kling-avatar-v2'],
        ['ai-ad-clone', 'AI Ad Clone', 'nano-banana-pro-edit-grsai'],
        ['product-avatar', 'Product Avatar', 'kling-avatar-v2'],
        ['product-video-generator', 'Product Video Generator', 'kling-3.0-i2v-kie'],
        ['product-image-generator', 'Product Image Generator', 'nano-banana-pro-edit-grsai'],
    ])('builds an exact route for the selected %s workflow with aligned title and model', (slug, title, model) => {
        const feature = creativeFeature(slug);
        expect(feature).toEqual(expect.objectContaining({ slug, title, model }));
        expect(creativeFeatureHref(slug)).toBe(`/features/${slug}`);
        expect(creativeFeatureHref(slug, { jobId: 'job_123', kind: 'image' })).toBe(`/features/${slug}?sourceJobId=job_123&sourceKind=image`);
    });

    test('uses Talking Avatar only when the Talking Avatar card is selected', () => {
        expect(creativeFeatureHref('talking-avatar')).toBe('/features/talking-avatar');
        expect(creativeFeatureHref('ai-human-generator')).not.toBe('/features/talking-avatar');
    });

    test('mobile routes provide the hub, detail, example, upload, consent and Create handoff', () => {
        const root = join(__dirname, '..', 'src', 'app', '(app)', 'features');
        const hub = readFileSync(join(root, 'index.tsx'), 'utf8');
        const detail = readFileSync(join(root, '[slug].tsx'), 'utf8');
        const create = readFileSync(join(root, '..', 'create', '[modelId].tsx'), 'utf8');
        expect(hub).toContain('CREATIVE_FEATURE_GROUPS');
        expect(hub).toContain('creativeFeatureHref(feature.slug, reuse ?? undefined)');
        expect(hub).not.toContain("pathname: '/features/[slug]'");
        expect(hub).toContain('feature.example.posterUrl ?? feature.example.url');
        expect(hub).toContain('contentFit="contain"');
        expect(detail).toContain('<Example feature={feature} />');
        expect(detail).toContain('DocumentPicker.getDocumentAsync');
        expect(detail).toContain("pathname: '/create/[modelId]'");
        expect(detail).toContain("t('features.rEQUIREDSOURCES')");
        expect(en['features.rEQUIREDSOURCES']).toBe('REQUIRED SOURCES');
        expect(detail).toContain('<SourcePicker');
        expect(detail).not.toContain('accessibilityRole="checkbox"');
        expect(detail).toContain('stageCreativeSourceHandoff');
        expect(detail).toContain("feature.kind === 'video' ? '9:16' : '1:1'");
        expect(detail).not.toContain('model.name');
        expect(create).toContain('readCreativeSourceHandoff');
        expect(create).toContain('sourceRights: hasReference ? true : undefined');
        expect(create).not.toContain("english('form.sourceRights')");
        expect(create).toContain('o.aspects.includes(guidedAspect)');
    });
});

describe('reuse a finished creation in a compatible guided tool', () => {
    test('validates route input and maps media types', () => {
        expect(kindForMime('image/png')).toBe('image');
        expect(kindForMime('video/mp4')).toBe('video');
        expect(kindForMime('audio/mpeg')).toBe('audio');
        expect(kindForMime('application/zip')).toBeNull();
        expect(readCreativeReuse('job_123', 'image')).toEqual({ jobId: 'job_123', kind: 'image' });
        expect(readCreativeReuse('../job', 'image')).toBeNull();
        expect(readCreativeReuse('job_123', 'document')).toBeNull();
    });

    test('shows only tools with a matching source slot and preserves no asset URL', () => {
        const reuse = { jobId: 'job_123', kind: 'audio' } as const;
        const compatible = compatibleCreativeFeatures('audio');
        expect(compatible.length).toBeGreaterThan(0);
        expect(compatible.every((feature) => feature.media.includes('audio'))).toBe(true);
        expect(compatible.map((feature) => feature.slug)).toContain('talking-avatar');
        expect(compatible.map((feature) => feature.slug)).not.toContain('product-image-generator');
        expect(creativeReuseHref(reuse.jobId, reuse.kind)).toEqual({ pathname: '/features', params: { sourceJobId: 'job_123', sourceKind: 'audio' } });
        expect(creativeReuseTargetHref('talking-avatar', reuse)).toEqual({ pathname: '/features/[slug]', params: { slug: 'talking-avatar', sourceJobId: 'job_123', sourceKind: 'audio' } });
    });

    test('hub, detail and picker carry the validated Library job without an asset URL', () => {
        const root = join(__dirname, '..', 'src', 'app', '(app)', 'features');
        const hub = readFileSync(join(root, 'index.tsx'), 'utf8');
        const detail = readFileSync(join(root, '[slug].tsx'), 'utf8');
        const picker = readFileSync(join(__dirname, '..', 'src', 'components', 'SourcePicker.tsx'), 'utf8');
        expect(hub).toContain('compatibleCreativeFeatures(reuse.kind)');
        expect(detail).toContain("[{ slot: reuse.kind, origin: 'asset', asset_id: reuse.jobId }]");
        expect(detail).toContain('references={references.filter(ref => ref.slot === slot.slot)}');
        expect(detail).toContain('uploaded: {}, fromLibrary: {}, references');
        expect(detail).toContain('initialReady={reuse?.kind === slot.slot}');
        expect(picker).toContain('initialReadyLabel');
    });
});

describe('example clips the phone can play', () => {
    const video = (url: string) => ({ kind: 'video' as const, url, posterUrl: 'https://cdn.lipsync.video/a.webp' });
    test('iOS cannot play WebM, so those examples show their still; MP4 plays', () => {
        expect(examplePlaysOn(video('https://cdn.lipsync.video/x/clip.webm'), 'ios')).toBe(false);
        expect(examplePlaysOn(video('https://cdn.lipsync.video/x/clip.WEBM?v=2'), 'ios')).toBe(false);
        expect(examplePlaysOn(video('https://cdn.lipsync.video/x/clip.mp4'), 'ios')).toBe(true);
        expect(examplePlaysOn(video('https://cdn.lipsync.video/x/clip.webm'), 'android')).toBe(true);
        expect(examplePlaysOn({ ...video('https://cdn.lipsync.video/x/still.webp'), kind: 'image' }, 'ios')).toBe(false);
    });
    test('every video example plays on iOS and Android and has a still to fall back to', () => {
        const videos = CREATIVE_FEATURES.filter((f) => f.example.kind === 'video');
        expect(videos.length).toBeGreaterThan(0);
        for (const os of ['ios', 'android']) {
            expect(videos.filter((f) => !examplePlaysOn(f.example, os)).map((f) => f.slug)).toEqual([]);
        }
        expect(videos.filter((f) => !f.example.posterUrl).map((f) => f.slug)).toEqual([]);
    });
});

describe('studio example cards on the phone', () => {
    const read = (...parts: string[]) => readFileSync(join(__dirname, '..', 'src', ...parts), 'utf8');
    test('the Example card is one shared component used by the tools page and Text to speech', () => {
        const card = read('components', 'ExampleCard.tsx');
        expect(card).toContain('export function Example(');
        expect(card).toContain('examplePlaysOn(feature.example, Platform.OS)');
        expect(read('app', '(app)', 'features', '[slug].tsx')).toContain("from '../../../components/ExampleCard'");
        const speech = read('components', 'speech', 'SpeechStudio.tsx');
        expect(speech).toContain("creativeFeature('text-to-speech')");
        expect(speech).toContain('<Example feature={textToSpeechExample} />');
    });
    test('the Text to speech example is media we host', () => {
        expect(creativeFeature('text-to-speech')!.example.url).toMatch(/^https:\/\/veyrnox\.ai\/examples\//);
    });
});

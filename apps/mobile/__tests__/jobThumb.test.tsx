import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { JobThumb, type AssetLinks } from '../src/components/JobThumb';

jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('../src/lib/videoPoster', () => ({ posterFor: async () => null }));

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

const links = (value: unknown): AssetLinks => ({ peek: () => undefined, request: async () => value, clear: () => {} }) as unknown as AssetLinks;

test('shows the picture itself for an image', async () => {
    await act(async () => root.render(<JobThumb links={links({ kind: 'file', url: 'https://files.test/a.png', mime: 'image/png', expiresAt: null, askedAt: 0 })} jobId="j1" />));
    expect(root.container.queryAll(n => n.props.source?.uri === 'https://files.test/a.png')).toHaveLength(1);
});

test('shows the song tile for audio and a play mark for video, never a blank box', async () => {
    await act(async () => root.render(<JobThumb links={links({ kind: 'file', url: 'u', mime: 'audio/mpeg', expiresAt: null, askedAt: 0 })} jobId="a1" />));
    expect(root.container.queryAll(n => n.props.testID === 'song-cover')).toHaveLength(1);
    await act(async () => root.render(<JobThumb links={links({ kind: 'file', url: 'u', mime: 'video/mp4', expiresAt: null, askedAt: 0 })} jobId="v1" />));
    expect(root.container.queryAll(n => n.props.testID === 'icon:playTriangle').length).toBeGreaterThan(0);
});

// QA 8.2: a video whose frame could not be made spun for ever in the Library picker.
test('a video with no poster frame stops spinning and keeps its play glyph', async () => {
    await act(async () => root.render(<JobThumb links={links({ kind: 'file', url: 'u', mime: 'video/mp4', expiresAt: null, askedAt: 0 })} jobId="v2" />));
    expect(root.container.queryAll(n => n.props.testID === 'job-thumb-loading')).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.testID === 'icon:playTriangle').length).toBeGreaterThan(0);
});

test('falls back to a plain glyph when the file cannot be reached', async () => {
    await act(async () => root.render(<JobThumb links={links({ kind: 'none' })} jobId="x" />));
    expect(root.container.queryAll(n => n.props.testID === 'icon:image')).toHaveLength(1);
});

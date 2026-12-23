import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { CelebrationHost } from '../src/components/CelebrationHost';
import { emitCelebration } from '../src/lib/veyMotion';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { webSequenceV3 } from './fixtures/webSequenceV3';

jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));

jest.mock('../src/lib/haptics', () => ({ playSuccess: jest.fn() }));
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true, useReducedMotionResolved: () => true }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('expo-router', () => ({ usePathname: () => '/create', router: { push: jest.fn() } }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'a', subscribeCacheUser: () => () => {} }));

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

test('the Ready card sits above the tab bar, clear of screen titles', async () => {
    await act(async () => root.render(<CelebrationHost />));
    await act(async () => { emitCelebration({ kind: 'success', ready: { jobId: 'j', mime: 'image/png', credits: 9 }, onShown: jest.fn(), onDone: jest.fn() }); });
    const toast = root.container.queryAll(node => node.props.pointerEvents === 'box-none' && node.props.style !== undefined)[0];
    const style = RN.StyleSheet.flatten(toast.props.style);
    expect(style.top).toBeUndefined();
    expect(style.bottom).toBeGreaterThanOrEqual(49);
});

test.each(['9:16', '16:9'] as const)('the %s approximate preview badge stays on one line above lower-third captions', async aspect => {
    const timeline = webSequenceV3();
    timeline.aspect = aspect;
    await act(async () => root.render(<PlaybackPreview timeline={timeline} frameStore={createFrameStore(15)}
        api={{ request: jest.fn() }} playing={false} localMediaUris={{}} />));
    const labels = root.container.queryAll(node => node.children.includes('Approximate preview'));
    expect(labels).toHaveLength(1);
    expect(labels[0].props).toMatchObject({ numberOfLines: 1, ellipsizeMode: 'tail', accessibilityLiveRegion: 'polite' });
    const badge = labels[0].parent!;
    expect(badge.props.pointerEvents).toBe('none');
    const style = RN.StyleSheet.flatten(badge.props.style);
    expect(style).toMatchObject({ position: 'absolute', top: 8, start: 8, maxWidth: '90%' });
    expect(style.bottom).toBeUndefined();
});

import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { CelebrationHost } from '../src/components/CelebrationHost';
import { emitCelebration } from '../src/lib/veyMotion';
import { styles as editorStyles } from '../src/components/editor/fullEditorStyles';

jest.mock('../src/lib/haptics', () => ({ playSuccess: jest.fn() }));
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true }));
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

test('the Approximate preview badge keeps to the bottom corner instead of covering the frame', () => {
    const badge: RN.ViewStyle = RN.StyleSheet.flatten(editorStyles.previewApproximateBadge) ?? {};
    expect(badge.top).toBeUndefined();
    expect(badge.bottom).toBeDefined();
    expect(badge.maxWidth).not.toBe('90%');
});

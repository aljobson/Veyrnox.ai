import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { OddlingPreview } from '../src/components/oddlings/OddlingPreview';
import type { StageScene } from '../src/lib/oddlings/stageNative';
import { MIN_TARGET } from '../src/lib/a11y';
import { t } from '../src/lib/i18n';

let mockStatus: (scene: Partial<StageScene>) => void, mockAttempt: number | undefined;
jest.mock('../src/components/oddlings/OddlingStage', () => ({ OddlingStage: ({ onStatus, attempt }: any) => { mockStatus = onStatus; mockAttempt = attempt; return null; } })); // drawn with Skia, tested in oddlingsStage.test.ts

const onFocus = jest.fn();
const later = { character_type: 'Human', rendering_style: 'Anime' };
let root: Root;
const show = (picks: Record<string, string>) => act(async () => root.render(<OddlingPreview picks={picks} focus="body" onFocus={onFocus} />));
const shown = () => JSON.stringify(root.container.toJSON());
const button = (label: string) => root.container.queryAll((node) => node.props.accessibilityRole === 'button' && JSON.stringify(node.toJSON()).includes(label))[0];

beforeEach(() => { (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; onFocus.mockClear(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('a pick is not called missing from the figure while its pictures load', async () => {
    await show({ character_type: 'Human' });
    await act(async () => mockStatus({ picks: { character_type: 'Human' }, seen: new Set(['character_type']), missing: 0 }));
    await show({ character_type: 'Human', hair: 'Beehive' });
    expect(shown()).not.toContain('Beehive');
});
test('a pick that only the finished picture can show is named', async () => {
    await show(later);
    await act(async () => mockStatus({ picks: later, seen: new Set(['character_type']), missing: 0 }));
    expect(shown()).toContain('Anime');
});
test('a picture that did not load can be tried again', async () => {
    await show(later);
    await act(async () => mockStatus({ picks: later, seen: new Set(), missing: 2 }));
    const before = mockAttempt ?? 0;
    await act(async () => button(t('oddlings.figure.missing')).props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockAttempt).toBe(before + 1);
});
test('the view buttons say which is chosen and are big enough to tap', async () => {
    await show(later);
    const close = button(t('oddlings.figure.closeUp')), body = button(t('oddlings.figure.fullBody'));
    expect([close.props.accessibilityState.selected, body.props.accessibilityState.selected]).toEqual([false, true]);
    expect(JSON.stringify(close.props.style)).toContain(`"minHeight":${MIN_TARGET}`);
    await act(async () => close.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(onFocus).toHaveBeenCalledWith('face');
});

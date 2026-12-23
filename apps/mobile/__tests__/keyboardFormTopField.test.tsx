import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { KeyboardFormScrollView } from '../src/components/KeyboardFormScrollView';
import { ModelDropdown } from '../src/components/create/ModelDropdown';
import type { CatalogModel } from '../src/lib/media';

jest.mock('../src/lib/premiumModels', () => ({ fetchPremiumModels: jest.fn().mockResolvedValue([]) }));
const KEYBOARD_TOP = 546, FIELD_HEIGHT = 46, VIEW_TOP = 100, GAP = 16;
const model = (id: string): CatalogModel => ({ id, name: id, modality: 'text-to-image', credits: 2, gated: false, durations: [], capabilities: {} });
const field = { measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) => done(0, 0, 300, FIELD_HEIGHT) };
const show = jest.fn();
let root: Root;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); show.mockClear(); root = createRoot();
    jest.spyOn(RN.TextInput.State, 'currentlyFocusedInput').mockReturnValue(field as never);
    jest.spyOn(RN.Keyboard, 'isVisible').mockReturnValue(true);
    jest.spyOn(RN.Keyboard, 'metrics').mockReturnValue({ screenX: 0, screenY: KEYBOARD_TOP, width: 402, height: 328 });
    const view = RN.ScrollView.prototype as unknown as Record<string, unknown>;
    view.scrollResponderScrollNativeHandleToKeyboard = show;
    view.measureInWindow = (done: (x: number, y: number, w: number, h: number) => void) => done(0, VIEW_TOP, 402, 350);
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); jest.restoreAllMocks(); });

const focusField = async (node: React.ReactNode, testID: string) => {
    await act(async () => root.render(<KeyboardFormScrollView>{node}</KeyboardFormScrollView>));
    const input = root.container.queryAll(n => n.props.testID === testID && typeof n.props.onFocus === 'function')[0];
    await act(async () => { input.props.onFocus({ nativeEvent: {} }); jest.runOnlyPendingTimers(); });
};

test('focusing the model search moves it to the top of the form, so its results show above the keyboard', async () => {
    await focusField(<ModelDropdown visible models={[model('a'), model('b')]} currentId="a" freeLeft={{}} onPick={() => undefined} />, 'model-search');
    expect(show).toHaveBeenLastCalledWith(field, KEYBOARD_TOP - FIELD_HEIGHT - GAP, true);
});

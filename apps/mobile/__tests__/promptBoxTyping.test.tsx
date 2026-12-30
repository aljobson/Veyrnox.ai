import { act } from 'react';
import { createRoot } from 'test-renderer';
import * as RN from 'react-native';
import { PromptBox } from '../src/components/create/PromptBox';
import { CREATE_LOOK, promptTextMax } from '../src/components/create/createLook';

void [RN.View, RN.Text, RN.TextInput, RN.Pressable];
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
const ios = RN.Platform.OS;
beforeEach(() => { root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); Object.defineProperty(RN.Platform, 'OS', { configurable: true, value: ios }); });
const input = () => root.container.queryAll(n => n.type === 'TextInput')[0];
const box = (value: string, extra = {}) => <PromptBox accessibilityLabel="box" value={value} onChangeText={() => {}} {...extra} />;
const max = () => promptTextMax(RN.Dimensions.get('window').height);

test('iOS can grow the box while the person types: no fixed height, only its smallest and tallest size', async () => {
    // iOS reports the text's height only when the box itself changes size, so a fixed height hides the line being typed.
    await act(async () => root.render(box('one\ntwo\nthree\nfour')));
    const style = RN.StyleSheet.flatten(input().props.style);
    expect(style.height).toBeUndefined();
    expect(style).toMatchObject({ minHeight: CREATE_LOOK.textMin, maxHeight: max() });
});

test('the box can always scroll to the line being typed', async () => {
    await act(async () => root.render(box('short')));
    expect(input().props.scrollEnabled).toBe(true);
});

test('a screen that tracks the caret still hears about it', async () => {
    const onSelectionChange = jest.fn();
    await act(async () => root.render(box('words', { onSelectionChange })));
    const event = { nativeEvent: { selection: { start: 2, end: 2 } } };
    await act(async () => input().props.onSelectionChange(event));
    expect(onSelectionChange).toHaveBeenCalledWith(event);
});

test('Android grows with the reported text height and stops at the tallest size', async () => {
    Object.defineProperty(RN.Platform, 'OS', { configurable: true, value: 'android' });
    const onContentSizeChange = jest.fn();
    await act(async () => root.render(box('words', { onContentSizeChange })));
    const report = (height: number) => act(async () => input().props.onContentSizeChange({ nativeEvent: { contentSize: { width: 300, height } } }));
    await report(120);
    expect(RN.StyleSheet.flatten(input().props.style).height).toBe(120);
    await report(9000);
    expect(RN.StyleSheet.flatten(input().props.style).height).toBe(max());
    expect(onContentSizeChange).toHaveBeenCalledTimes(2);
});

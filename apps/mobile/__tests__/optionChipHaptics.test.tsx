import * as RN from 'react-native';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { ComposerIconButton, OptionChip } from '../src/components/create/OptionChip';

const mockSelection = jest.fn(async () => {});
jest.mock('../src/lib/haptics', () => ({ playSelection: () => mockSelection() }));
void RN.Pressable;

let root: Root;
beforeEach(() => { mockSelection.mockClear(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

const pressables = () => root.container.queryAll(n => typeof n.props.onClick === 'function' && typeof n.props.accessibilityLabel === 'string');

test('a Create option chip clicks once and still opens its options', async () => {
    const onPress = jest.fn();
    await act(async () => root.render(<OptionChip icon="sliders" setting="More" onPress={onPress} />));
    await act(async () => pressables()[0].props.onClick({ nativeEvent: {} }));
    expect(mockSelection).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);
});

test('the composer icon button clicks once and still runs its action', async () => {
    const onPress = jest.fn();
    await act(async () => root.render(<ComposerIconButton icon="paperclip" label="Attach" onPress={onPress} />));
    await act(async () => pressables()[0].props.onClick({ nativeEvent: {} }));
    expect(mockSelection).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);
});

test('a chip with no action has nothing to press and never clicks', async () => {
    await act(async () => root.render(<OptionChip icon="sliders" setting="Format" value="9:16" />));
    expect(pressables()).toHaveLength(0);
    expect(mockSelection).not.toHaveBeenCalled();
});

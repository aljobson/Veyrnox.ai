import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { IconChoiceGrid } from '../src/components/ui';

void [RN.View, RN.Text, RN.Pressable, RN.Image];
let root: Root;
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });
const choice = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'radio' && n.props.accessibilityLabel === label)[0];

test('shows the chosen tile, blocks a disabled choice, and reports a pick', async () => {
    const onChange = jest.fn();
    await act(async () => root.render(<IconChoiceGrid accessibilityLabel="Instrument" value="drums" onChange={onChange}
        options={[{ value: 'vocals', icon: 'microphone', label: 'Vocals' }, { value: 'drums', icon: 'drum', label: 'Drums' },
            { value: 'bass', label: 'Bass', disabled: true }]} />));
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'radiogroup')[0].props.accessibilityLabel).toBe('Instrument');
    expect(choice('Drums').props.accessibilityState).toMatchObject({ selected: true, checked: true, disabled: false });
    expect(choice('Vocals').props.accessibilityState).toMatchObject({ selected: false, checked: false });
    expect(choice('Bass').props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => choice('Bass').props.onClick(event));
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => choice('Vocals').props.onClick(event));
    expect(onChange).toHaveBeenCalledWith('vocals');
});

test('a disabled grid ignores every pick', async () => {
    const onChange = jest.fn();
    await act(async () => root.render(<IconChoiceGrid accessibilityLabel="Format" value={undefined} disabled onChange={onChange}
        options={[{ value: 'mp3', label: 'MP3' }, { value: 'wav', label: 'WAV' }]} />));
    await act(async () => choice('MP3').props.onClick(event));
    expect(onChange).not.toHaveBeenCalled();
    expect(choice('WAV').props.accessibilityState).toMatchObject({ disabled: true, selected: false });
});

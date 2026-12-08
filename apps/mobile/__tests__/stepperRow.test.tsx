import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { StepperRow } from '../src/components/ui/StepperRow';

let root: Root;
const pressable = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label && typeof node.props.onClick === 'function')[0];

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });

test('shows the value between two icon buttons that keep their full spoken labels', async () => {
    const onLess = jest.fn(); const onMore = jest.fn();
    await act(async () => root.render(<StepperRow value="Start: 5 s" lessLabel="Start earlier" moreLabel="Start later" onLess={onLess} onMore={onMore} />));
    expect(root.container.queryAll(node => node.props.children === 'Start: 5 s').length).toBeGreaterThan(0);
    await act(async () => pressable('Start earlier').props.onClick({ nativeEvent: {} }));
    await act(async () => pressable('Start later').props.onClick({ nativeEvent: {} }));
    expect(onLess).toHaveBeenCalledTimes(1);
    expect(onMore).toHaveBeenCalledTimes(1);
});

test('a disabled side does not call its handler', async () => {
    const onLess = jest.fn();
    await act(async () => root.render(<StepperRow value="0 s" lessLabel="Less" moreLabel="More" lessDisabled onLess={onLess} onMore={jest.fn()} />));
    const less = root.container.queryAll(node => node.props.accessibilityLabel === 'Less' && node.props.accessibilityState?.disabled === true)[0];
    expect(less).toBeDefined();
    if (typeof less.props.onClick === 'function') await act(async () => less.props.onClick({ nativeEvent: {} }));
    expect(onLess).not.toHaveBeenCalled();
});

import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { usePreventRemove } from 'expo-router';
import { useEditorLeaveGuard } from '../src/components/editor/useEditorLeaveGuard';
jest.mock('expo-router', () => ({ usePreventRemove: jest.fn() }));
let root: Root, disable: jest.Mock, leave: jest.Mock, back: jest.Mock;
let guard: ReturnType<typeof useEditorLeaveGuard>;
const prevented = () => jest.mocked(usePreventRemove).mock.calls.at(-1)![0];
const callback = () => jest.mocked(usePreventRemove).mock.calls.at(-1)![1]!;
const tick = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
function Harness() { guard = useEditorLeaveGuard(leave, back); return null; }
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks(); root = createRoot(); disable = jest.fn(); back = jest.fn(); leave = jest.fn(async () => true);
    jest.mocked(usePreventRemove).mockReturnValue(disable);
    await act(async () => root.render(<Harness />));
});
afterEach(async () => { await act(async () => root.unmount()); });
test('prevention covers the whole visit and repeats only after rendering false', async () => {
    expect(prevented()).toBe(true);
    const repeat = jest.fn(() => expect(prevented()).toBe(false));
    leave.mockImplementation(async () => { expect(prevented()).toBe(true); return true; });
    await act(async () => callback()({ data: { action: { type: 'GO_BACK' } }, repeat }));
    await tick();
    expect(leave).toHaveBeenCalledTimes(1); expect(repeat).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<Harness />)); expect(repeat).toHaveBeenCalledTimes(1);
});
test('Stay after a failed save preserves prevention and discards repeat', async () => {
    leave.mockResolvedValue(false);
    const repeat = jest.fn();
    await act(async () => callback()({ data: { action: { type: 'GO_BACK' } }, repeat }));
    expect(prevented()).toBe(true); expect(repeat).not.toHaveBeenCalled();
});
test('pending save/flush is awaited and repeated navigation cannot duplicate it', async () => {
    let finish!: (saved: boolean) => void;
    leave.mockImplementation(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const repeat = jest.fn();
    await act(async () => { callback()({ data: { action: { type: 'GO_BACK' } }, repeat }); callback()({ data: { action: { type: 'GO_BACK' } }, repeat }); });
    expect(prevented()).toBe(true); expect(repeat).not.toHaveBeenCalled(); expect(leave).toHaveBeenCalledTimes(1);
    await act(async () => finish(true)); await tick(); expect(repeat).toHaveBeenCalledTimes(1);
});
test('Done shares the flow; teardown disables prevention without prompting', async () => {
    await act(async () => guard.done()); await tick(); expect(back).toHaveBeenCalledTimes(1); expect(leave).toHaveBeenCalledTimes(1);
    leave.mockClear(); back.mockClear(); disable.mockClear();
    await act(async () => guard.teardown(back)); expect(disable).toHaveBeenCalledTimes(1); expect(leave).not.toHaveBeenCalled(); expect(back).toHaveBeenCalledTimes(1);
});
// QA 2026-12-06: the editor needed two taps on Back. The router publishes the released block in a render after this
// commit's effects, so Back must release it itself and navigate only after that render.
test('one tap on Back releases the block first and leaves after the router has rendered it', async () => {
    jest.useFakeTimers();
    try {
        const order: string[] = [];
        disable.mockImplementation(() => order.push('release'));
        back.mockImplementation(() => order.push('back'));
        await act(async () => guard.done());
        expect(order).toEqual(['release']);
        await act(async () => jest.runOnlyPendingTimers());
        expect(order).toEqual(['release', 'back']);
        expect(leave).toHaveBeenCalledTimes(1);
    } finally {
        jest.useRealTimers();
    }
});

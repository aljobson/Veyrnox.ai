import { act } from 'react';
import { createRoot } from 'test-renderer';
import { useHoldRepeat } from '../src/components/editor/useHoldRepeat';

let hold: ReturnType<typeof useHoldRepeat>;
function Probe({ step }: { step(amount: number): void }) { hold = useHoldRepeat(step); return null; }

test('a tap moves one frame, holding speeds up past ten seconds, and release or closing stops it', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    let frames = 0; const root = createRoot();
    await act(async () => root.render(<Probe step={amount => { frames += amount; }} />));
    hold.onPress(); expect(frames).toBe(1);
    frames = 0; hold.onLongPress(); jest.advanceTimersByTime(900); expect(frames).toBe(10);
    jest.advanceTimersByTime(2700); expect(frames).toBeGreaterThan(300);
    hold.onPressOut(); const released = frames; jest.advanceTimersByTime(1000); expect(frames).toBe(released);
    hold.onLongPress(); await act(async () => root.unmount()); jest.advanceTimersByTime(1000); expect(frames).toBe(released);
    jest.useRealTimers();
});

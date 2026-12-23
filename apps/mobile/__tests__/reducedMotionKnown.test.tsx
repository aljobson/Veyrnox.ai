import { act } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createRoot } from 'test-renderer';
import { modalAnimationType } from '../src/components/ui/modalMotion';
import { useReducedMotion, useReducedMotionResolved } from '../src/components/ui/useReducedMotion';

let changed: (value: boolean) => void = () => {};

function Early() { useReducedMotion(); return null; }
// Stands for a pop-up that mounts already open: its entrance starts from the animation of its first render.
function PopUp({ seen }: { readonly seen: string[] }) { seen.push(modalAnimationType(useReducedMotionResolved(), 'fade')); return null; }

async function firstRenderOfPopUp() {
    const seen: string[] = [];
    const root = createRoot();
    await act(async () => root.render(<PopUp seen={seen} />));
    await act(async () => root.unmount());
    return seen[0];
}

beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, handler: (value: boolean) => void) => {
        changed = handler;
        return { remove: () => {} };
    }) as never);
});

test('a pop-up that mounts open knows the setting from its first render once the app has read it', async () => {
    const app = createRoot();
    await act(async () => app.render(<Early />));

    expect(await firstRenderOfPopUp()).toBe('none');

    await act(async () => app.unmount());
});

test('a change to the setting reaches the next pop-up straight away', async () => {
    const app = createRoot();
    await act(async () => app.render(<Early />));
    await act(async () => changed(false));

    expect(await firstRenderOfPopUp()).toBe('fade');

    await act(async () => app.unmount());
});

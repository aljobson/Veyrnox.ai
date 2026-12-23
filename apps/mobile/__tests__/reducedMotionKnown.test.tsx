import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createRoot } from 'test-renderer';
import { modalAnimationType } from '../src/components/ui/modalMotion';
import { ReducedMotionWatch, useReducedMotion, useReducedMotionResolved } from '../src/components/ui/useReducedMotion';

// The system's side: it tells only the listeners that are still there.
const listeners = new Set<(value: boolean) => void>();
const changed = (value: boolean) => { listeners.forEach(tell => tell(value)); };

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
        listeners.add(handler);
        return { remove: () => { listeners.delete(handler); } };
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

test('a change made while no screen reads the setting still reaches the next pop-up', async () => {
    const app = createRoot();
    await act(async () => app.render(<ReducedMotionWatch />));
    await act(async () => changed(false));
    expect(await firstRenderOfPopUp()).toBe('fade');
    // The pop-up's own read has just answered; the change after it is heard by the app's listener alone.
    await act(async () => changed(true));

    expect(listeners.size).toBe(1);
    expect(await firstRenderOfPopUp()).toBe('none');

    await act(async () => app.unmount());
});

test('the root layout keeps that listener for as long as the app runs', () => {
    expect(readFileSync(join(__dirname, '../src/app/_layout.tsx'), 'utf8')).toContain('<ReducedMotionWatch />');
});

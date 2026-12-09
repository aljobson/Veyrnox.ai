import { act } from 'react';
import { createRoot } from 'test-renderer';
import { emitScrollTick, useOnScreen } from '../src/lib/useOnScreen';

jest.mock('react-native', () => ({ Dimensions: { get: () => ({ width: 400, height: 800 }) } }));

let box = { x: 0, y: 100, width: 150, height: 200 };
const ref = { current: { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(box.x, box.y, box.width, box.height) } };
let seen = false;
function Probe() { seen = useOnScreen(ref as never); return null; }

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

test('a tile inside the window is on screen, and scrolling it out turns it off, back in turns it on', async () => {
    box = { x: 0, y: 100, width: 150, height: 200 };
    const root = createRoot();
    try {
        await act(async () => root.render(<Probe />));
        expect(seen).toBe(true);
        box = { ...box, y: 2000 };
        await act(async () => emitScrollTick());
        expect(seen).toBe(false);
        box = { ...box, y: 300 };
        await act(async () => emitScrollTick());
        expect(seen).toBe(true);
        box = { ...box, x: 900 };
        await act(async () => emitScrollTick());
        expect(seen).toBe(false);
    } finally { await act(async () => root.unmount()); }
});

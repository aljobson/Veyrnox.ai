import { act } from 'react';
import { Animated, PanResponder } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { MenuDrawer } from '../src/components/MenuDrawer';

jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true, useReducedMotionResolved: () => true }));
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ getAccessToken: jest.fn() }) }));
jest.mock('../src/lib/auth/accountCalls', () => ({ fetchProfile: jest.fn(async () => null) }));

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('the pan responder is built once, not again when the parent re-renders', async () => {
    const create = jest.spyOn(PanResponder, 'create');
    const onDismiss = jest.fn();
    await act(async () => root.render(<MenuDrawer open onClose={jest.fn()} onDismiss={onDismiss} />));
    const built = create.mock.calls.length;
    await act(async () => root.render(<MenuDrawer open onClose={jest.fn()} onDismiss={onDismiss} />));
    expect(create.mock.calls.length).toBe(built);
});

test('a release that closes the drawer calls the onClose of the latest render', async () => {
    const create = jest.spyOn(PanResponder, 'create');
    // Run each animation's end callback at once, so the close gesture completes synchronously.
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({ start: (done?: () => void) => done?.(), stop: jest.fn(), reset: jest.fn() }) as never);
    const first = jest.fn();
    const latest = jest.fn();
    await act(async () => root.render(<MenuDrawer open onClose={first} onDismiss={jest.fn()} />));
    await act(async () => root.render(<MenuDrawer open onClose={latest} onDismiss={jest.fn()} />));
    const config = create.mock.calls[0][0] as { onPanResponderRelease: (event: unknown, gesture: unknown) => void };
    await act(async () => config.onPanResponderRelease({} as never, { dx: -200, dy: 0, vx: 0 } as never));
    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
});

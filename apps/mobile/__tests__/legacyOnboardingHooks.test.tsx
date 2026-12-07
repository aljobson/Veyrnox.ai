import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import Onboarding from '../src/app/onboarding';
import { setLocaleFromDevice } from '../src/lib/i18n';

jest.mock('../src/lib/signupDraft', () => ({ firstRunEnabled: () => false }));
jest.mock('../src/components/PreAuthOneQuestion', () => ({ PreAuthOneQuestion: () => null }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('../src/lib/analytics/events', () => ({ captureEvent: jest.fn() }));
jest.mock('../src/lib/markWelcomeSeen', () => ({ markWelcomeSeen: jest.fn(async () => {}) }));
jest.mock('../src/lib/preAuthOnboarding', () => ({
    readPreAuthOnboarding: jest.fn(async () => ({ completed: false })),
    savePreAuthAnswers: jest.fn(async () => {}),
    completePreAuthOnboarding: jest.fn(async () => {}),
    browsePreAuthOnboarding: jest.fn(async () => {}),
    skipPreAuthOnboarding: jest.fn(async () => {}),
}));
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => mockRouter }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../src/components/ui', () => {
    const React = jest.requireActual('react');
    const el = (type: string) => ({ children, ...props }: any) => React.createElement(type, props, children);
    return {
        Text: el('text'), Icon: () => null, Card: el('card'), Button: el('button'), VividCard: el('vivid'),
        themedStyles: (fn: any) => fn(jest.requireActual('../src/theme').tokensForScheme('dark')),
        useThemedStyles: (s: any) => s,
    };
});

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('the legacy onboarding renders its intro after loading without changing hook order', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => root.render(<Onboarding />));
    await act(async () => { await Promise.resolve(); });
    expect(root.container.queryAll(n => n.type === 'button').length).toBeGreaterThan(0);
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/more hooks|order of Hooks/);
    errors.mockRestore();
});

import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Agent from '../src/app/(app)/create/agent';
import { requestPlan, approvePlan, type Plan } from '../src/lib/montage';
import { t } from '../src/lib/i18n';
import { DEFAULT_APPEARANCE, tokensForScheme } from '../src/theme';
import { AppearanceContext } from '../src/components/ui';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { clearVideoAgentDraft } from '../src/lib/videoAgentDraft';

const mockReplace = jest.fn();
const mockApi = {};
let mockBalance = 100;
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: ({ children }: any) => children, useRouter: () => ({ replace: mockReplace }), useFocusEffect: (fn: any) => require('react').useEffect(fn, []) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => mockBalance }));
const mockEnsure = jest.fn(async (..._args: unknown[]) => {});
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: (...args: unknown[]) => mockEnsure(...args), hasAgreed: async () => true } }));
jest.mock('../src/lib/montage', () => ({ ...jest.requireActual('../src/lib/montage'), requestPlan: jest.fn(), approvePlan: jest.fn() }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable, RN.ActivityIndicator];
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
let root: Root;
let plan: Plan;
const control = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label)[0];
jest.setTimeout(20000);
const planLabel = `${t('videoAgent.plan')}, free`;
const approvalLabel = () => t('videoAgent.approve', { credits: String(plan.credits) });
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
    mockReplace.mockClear();
    mockBalance = 100;
    plan = { planId: 'plan', idempotencyKey: 'key', seconds: 10, summary: 'A calm film', credits: 20,
        aspect: '9:16', narrationText: 'Exact words', expiresAt: Math.floor(Date.now() / 1000) + 1800 };
    jest.mocked(requestPlan).mockReset().mockImplementation(async () => plan);
    jest.mocked(approvePlan).mockReset().mockResolvedValue('job');
    mockEnsure.mockReset().mockResolvedValue(undefined);
});
afterEach(async () => { await act(async () => root.unmount()); });
async function render() {
    await act(async () => root.render(<AppearanceContext.Provider value={{ ...DEFAULT_APPEARANCE, theme: 'light' }}><Agent /></AppearanceContext.Provider>));
}
async function fill() {
    await act(async () => control(t('videoAgent.briefLabel')).props.onChangeText('A calm sunrise over the sea'));
    // Narration lives behind its chip on the one-screen form.
    await act(async () => control(t('create.composer.narration')).props.onClick(event));
    await act(async () => control(t('videoAgent.narration')).props.onChangeText('Exact words'));
}
async function makePlan() { await act(async () => control(planLabel).props.onClick(event)); }

beforeEach(async () => { clearVideoAgentDraft(); resetCacheUser(); await bindCacheUser('agent-user'); });
const shown = (value: string) => root.container.queryAll(n => n.children.includes(value)).length > 0;
async function reopen() { await act(async () => root.unmount()); root = createRoot(); await render(); }

test('leaving and reopening the screen keeps the brief and its free plan', async () => {
    await render(); await fill(); await makePlan();
    expect(shown('A calm film')).toBe(true);
    await reopen();
    expect(control(t('videoAgent.briefLabel')).props.value).toBe('A calm sunrise over the sea');
    expect(shown('A calm film')).toBe(true);
    expect(control(approvalLabel())).toBeDefined();
    expect(requestPlan).toHaveBeenCalledTimes(1);
});

test('a paid approval clears the kept plan', async () => {
    await render(); await fill(); await makePlan();
    await act(async () => control(approvalLabel()).props.onClick(event));
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/job/[id]', params: { id: 'job' } });
    await reopen();
    expect(control(t('videoAgent.briefLabel')).props.value).toBe('');
    expect(shown('A calm film')).toBe(false);
});

test('another account does not see the kept plan', async () => {
    await render(); await fill(); await makePlan();
    resetCacheUser(); await bindCacheUser('someone-else');
    await reopen();
    expect(control(t('videoAgent.briefLabel')).props.value).toBe('');
    expect(shown('A calm film')).toBe(false);
});

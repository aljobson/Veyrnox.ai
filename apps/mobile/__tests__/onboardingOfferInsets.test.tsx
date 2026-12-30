import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { OnboardingOffer } from '../src/components/OnboardingOffer';
import { setLocaleFromDevice } from '../src/lib/i18n';

const mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => mockInsets }));
jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: () => null }));
jest.mock('../src/billing/TrialPreview', () => ({ TrialPreviewBody: () => null }));
jest.mock('../src/components/legal/LegalSheet', () => ({ LegalSheetContent: () => null }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.Modal];

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); root = createRoot(); });
afterEach(async () => act(async () => root.unmount()));

async function sidePadding(insets: typeof mockInsets) {
    Object.assign(mockInsets, insets);
    await act(async () => root.render(<OnboardingOffer close={jest.fn()} signIn={jest.fn()} />));
    const [screen] = root.container.queryAll(n => n.props.testID === 'onboarding-offer');
    const style = RN.StyleSheet.flatten(screen.props.style);
    return { left: style.paddingLeft ?? style.paddingHorizontal, right: style.paddingRight ?? style.paddingHorizontal };
}

test('the plan screen keeps its text clear of a camera strip on the right', async () => {
    expect(await sidePadding({ top: 0, right: 80, bottom: 21, left: 0 })).toEqual({ left: 20, right: 100 });
});

test('the plan screen keeps its text clear of a camera strip on the left', async () => {
    expect(await sidePadding({ top: 0, right: 0, bottom: 21, left: 59 })).toEqual({ left: 79, right: 20 });
});

test('an upright phone keeps the usual side margins', async () => {
    expect(await sidePadding({ top: 62, right: 0, bottom: 34, left: 0 })).toEqual({ left: 20, right: 20 });
});

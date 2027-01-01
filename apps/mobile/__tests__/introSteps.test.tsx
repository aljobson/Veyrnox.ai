import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { IntroSteps } from '../src/components/IntroSteps';
import { choiceHue } from '../src/lib/firstRunChoices';
import type { IntroDraft } from '../src/lib/introDraft';
import { t } from '../src/lib/i18n';

// The cleanup a real screen runs when another one opens over it while it stays mounted.
let mockBlur: undefined | void | (() => void);
jest.mock('expo-router', () => ({
    Stack: { Screen: () => null },
    useFocusEffect: (effect: () => void | (() => void)) => require('react').useEffect(() => { mockBlur = effect(); return mockBlur; }, [effect]),
}));
jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: () => null }));
jest.mock('../src/components/OnboardingQuestionProgress', () => ({ OnboardingQuestionProgress: 'OnboardingQuestionProgress' }));
jest.mock('../src/components/OnboardingChoice', () => ({ OnboardingChoice: 'OnboardingChoice' }));

let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
});
afterEach(() => { act(() => root.unmount()); });

test.each([1, 2, 3])('step %i gives each answer the next card colour', async step => {
    await act(async () => root.render(
        <IntroSteps draft={{ step, choice: 'video' } as never} busy={false} change={jest.fn()} finish={jest.fn()} skip={jest.fn()} />,
    ));
    const tones = root.container.queryAll(n => n.type === 'OnboardingChoice').map(n => n.props.tone);
    expect(tones.length).toBeGreaterThan(1);
    expect(tones).toEqual(tones.map((_, index) => choiceHue(index)));
    // Colours may repeat in a long list, but never on two cards in a row.
    expect(tones.every((tone, index) => index === 0 || tone !== tones[index - 1])).toBe(true);
});

describe('an answer moves on by itself', () => {
    const change = jest.fn(), finish = jest.fn(), skip = jest.fn();
    const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
    const open = (draft: IntroDraft, error?: string) => act(async () => root.render(
        <IntroSteps draft={draft} busy={false} error={error} change={change} finish={finish} skip={skip} />,
    ));
    // A question that has been on screen long enough to be read.
    const render = async (draft: IntroDraft, error?: string) => { await open(draft, error); await pass(400); };
    const answer = (label: string) => root.container.queryAll(n => n.type === 'OnboardingChoice' && n.props.label === label)[0];
    const button = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label)[0];
    const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
    const role: IntroDraft = { goal: 'image', choice: 'image', step: 1 };
    const last: IntroDraft = { ...role, step: 2, role: 'creator' };

    beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); });
    afterEach(() => jest.useRealTimers());

    test('there is no Continue button, before or after an answer', async () => {
        await render(role);
        expect(button(t('vibe.language.continue'))).toBeUndefined();
        await render({ ...role, role: 'creator' });
        expect(button(t('vibe.language.continue'))).toBeUndefined();
        expect(button(t('create.firstGoal.skip'))).toBeDefined();
    });

    test('a tap shows the tick for a moment, then opens the next question', async () => {
        await render(role);
        await act(async () => answer(t('onboarding.intro.creator')).props.onPress());
        expect(change.mock.calls).toEqual([[{ ...role, role: 'creator' }]]);
        await pass(400);
        expect(change.mock.calls.slice(1)).toEqual([[{ ...role, role: 'creator', step: 2 }]]);
        expect(finish).not.toHaveBeenCalled();
    });

    test('the last answer finishes with that answer included', async () => {
        await render(last);
        await act(async () => answer(t('create.firstRun.dest.private')).props.onPress());
        expect(finish).not.toHaveBeenCalled();
        await pass(400);
        expect(finish.mock.calls).toEqual([[{ ...last, destination: 'private' }]]);
    });

    test('a quick second tap is ignored, so one tap never answers twice', async () => {
        await render(role);
        await act(async () => { answer(t('onboarding.intro.creator')).props.onPress(); answer(t('onboarding.intro.pro')).props.onPress(); });
        await pass(400);
        expect(change.mock.calls.map(([next]) => [next.role, next.step])).toEqual([['creator', 1], ['creator', 2]]);
    });

    test('a question that has only just opened ignores taps, so a double tap on the page before never answers or skips it', async () => {
        const tapBoth = () => act(async () => { answer(t('create.firstRun.dest.private')).props.onPress(); button(t('create.firstGoal.skip')).props.onClick(event); });
        await open(last);
        await pass(250);
        await tapBoth();
        await pass(1000);
        expect(change).not.toHaveBeenCalled();
        expect(finish).not.toHaveBeenCalled();
        expect(skip).not.toHaveBeenCalled();
        // Each new question starts its own pause.
        await open({ ...role, choice: 'video', goal: 'video', step: 3 });
        await act(async () => answer(t('onboarding.intro.story')).props.onPress());
        expect(change).not.toHaveBeenCalled();
        await pass(400);
        await act(async () => answer(t('onboarding.intro.story')).props.onPress());
        expect(change).toHaveBeenCalledTimes(1);
    });

    test('tapping the answer already chosen moves on, so coming Back never gets stuck', async () => {
        await render({ ...role, role: 'creator' });
        await act(async () => answer(t('onboarding.intro.creator')).props.onPress());
        await pass(400);
        expect(change).toHaveBeenLastCalledWith({ ...role, role: 'creator', step: 2 });
    });

    test('Back or Skip straight after a tap cancels the move', async () => {
        await render(last);
        await act(async () => answer(t('create.firstRun.dest.private')).props.onPress());
        await act(async () => root.container.queryAll(n => n.type === 'OnboardingQuestionProgress')[0].props.onBack());
        await pass(400);
        expect(finish).not.toHaveBeenCalled();
        expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ step: 1 }));

        await act(async () => answer(t('create.firstRun.dest.private')).props.onPress());
        await act(async () => button(t('create.firstGoal.skip')).props.onClick(event));
        await pass(400);
        expect(skip).toHaveBeenCalledTimes(1);
        expect(finish).not.toHaveBeenCalled();
    });

    test('leaving the screen cancels the move', async () => {
        await render(last);
        await act(async () => answer(t('create.firstRun.dest.private')).props.onPress());
        await act(async () => root.render(<></>));
        await pass(400);
        expect(finish).not.toHaveBeenCalled();
    });

    test('another screen opening on top cancels the move, and the answer can be tapped again on return', async () => {
        await render(last);
        await act(async () => answer(t('create.firstRun.dest.private')).props.onPress());
        await act(async () => { mockBlur?.(); });
        await pass(400);
        expect(finish).not.toHaveBeenCalled();
        await act(async () => answer(t('create.firstRun.dest.private')).props.onPress());
        await pass(400);
        expect(finish).toHaveBeenCalledTimes(1);
    });

    test('a failed save offers Retry only when there is an answer to send again', async () => {
        await render(last, 'failed');
        expect(button(t('recovery.retry'))).toBeUndefined();
        const answered: IntroDraft = { ...last, destination: 'private' };
        await render(answered, 'failed');
        await act(async () => button(t('recovery.retry')).props.onClick(event));
        expect(finish.mock.calls).toEqual([[answered]]);
    });

    test('Retry on an earlier question saves its answer again as it moves on', async () => {
        await render({ ...role, role: 'creator' }, 'failed');
        await act(async () => button(t('recovery.retry')).props.onClick(event));
        expect(change.mock.calls).toEqual([[{ ...role, role: 'creator', step: 2 }]]);
    });
});

import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { IntroSteps } from '../src/components/IntroSteps';
import { choiceHue } from '../src/lib/firstRunChoices';

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: () => null }));
jest.mock('../src/components/OnboardingQuestionProgress', () => ({ OnboardingQuestionProgress: () => null }));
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

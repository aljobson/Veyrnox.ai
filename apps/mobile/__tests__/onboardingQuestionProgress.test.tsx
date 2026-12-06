import { act } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { FirstRunQuestion } from '../src/components/FirstRunQuestion';
import { t } from '../src/lib/i18n';

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
jest.mock('expo-video', () => ({
    useVideoPlayer: () => ({ muted: false, loop: false, play: jest.fn(), pause: jest.fn(), replaceAsync: jest.fn(async () => undefined) }),
    VideoView: 'VideoView',
}));
jest.mock('expo-image', () => ({ Image: 'Image' }));

let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => true);
    root = createRoot();
});
afterEach(() => act(() => root.unmount()));

const hasText = (text: string) => root.container.queryAll(n => n.children.includes(text)).length > 0;

test('question 1 shows the same progress as the follow-ups when it is step 1 of 3', () => {
    act(() => root.render(<FirstRunQuestion progress={{ step: 1, total: 3 }} onAnswer={() => undefined} />));
    expect(hasText(t('onboarding.progress', { current: 1, total: 3 }))).toBe(true);
    expect(root.container.queryAll(n => n.props.testID === 'onboarding-progress-on')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.testID === 'onboarding-progress-off')).toHaveLength(2);
    expect(hasText(t('onboarding.back'))).toBe(false);
});

test('question 1 without progress keeps its old look', () => {
    act(() => root.render(<FirstRunQuestion onAnswer={() => undefined} />));
    expect(hasText(t('onboarding.progress', { current: 1, total: 3 }))).toBe(false);
    expect(root.container.queryAll(n => n.props.testID === 'onboarding-progress-on' || n.props.testID === 'onboarding-progress-off')).toHaveLength(0);
});

test('the pre-sign-in goal question is step 1 of the same three', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'components', 'PreAuthOneQuestion.tsx'), 'utf8');
    expect(src).toMatch(/<FirstRunQuestion[^>]*progress=\{\{ step: 1, total: TOTAL \}\}/);
});

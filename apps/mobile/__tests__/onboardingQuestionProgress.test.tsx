import { act } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { FirstRunQuestion, GOAL_CHOICE_ICON } from '../src/components/FirstRunQuestion';
import { t } from '../src/lib/i18n';
import { ds, DEFAULT_APPEARANCE, tokensForScheme } from '../src/theme';
import { AppearanceContext } from '../src/components/ui/AppearanceContext';
import { OnboardingChoice } from '../src/components/OnboardingChoice';
import { FirstRunFollowUp } from '../src/components/FirstRunFollowUp';
import { OnboardingQuestionProgress } from '../src/components/OnboardingQuestionProgress';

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

test('question 1 shows the same progress as the follow-ups when it is step 1 of 3', async () => {
    await act(async () => root.render(<FirstRunQuestion progress={{ step: 1, total: 3 }} onAnswer={() => undefined} />));
    expect(hasText(t('onboarding.progress', { current: 1, total: 3 }))).toBe(true);
    expect(root.container.queryAll(n => n.props.testID === 'onboarding-progress-on')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.testID === 'onboarding-progress-off')).toHaveLength(2);
    expect(hasText(t('onboarding.back'))).toBe(false);
    const label = root.container.queryAll(n => n.props.testID === 'onboarding-progress-label')[0];
    expect(label.props.numberOfLines).toBe(2);
    expect(StyleSheet.flatten(label.props.style)).toMatchObject({ flexShrink: 1, textAlign: 'right' });
    const row = root.container.queryAll(n => StyleSheet.flatten(n.props.style)?.minHeight === 52)[0];
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({ minHeight: 52, alignSelf: 'stretch', gap: ds.space.sm, flexDirection: 'row', alignItems: 'center' });
});

test.each(['light', 'dark', 'oled'] as const)('the %s progress header shares an opaque screen background and one gutter for both rows', async theme => {
    const settings = { ...DEFAULT_APPEARANCE, theme };
    const palette = tokensForScheme(theme === 'light' ? 'light' : 'dark', settings);
    await act(async () => root.render(<AppearanceContext.Provider value={settings}>
        <OnboardingQuestionProgress step={2} total={3} onBack={() => undefined} />
    </AppearanceContext.Provider>));
    const header = root.container.queryAll(n => n.props.testID === 'onboarding-progress-header')[0];
    expect(StyleSheet.flatten(header.props.style)).toMatchObject({
        backgroundColor: palette.bg, zIndex: 1, paddingBottom: ds.space.sm, paddingHorizontal: ds.space.gutter,
    });
    expect(header.children).toHaveLength(2);
    for (const row of header.children) {
        if (typeof row === 'string') throw new Error('Expected a header row');
        const style = StyleSheet.flatten(row.props.style);
        for (const key of ['padding', 'paddingHorizontal', 'paddingLeft', 'paddingRight', 'paddingStart', 'paddingEnd']) {
            expect(style[key] ?? 0).toBe(0);
        }
    }
});

test.each([1, 2, 3])('question %i places the solid header before and outside the flexible scroll area', async step => {
    await act(async () => root.render(step === 1
        ? <FirstRunQuestion progress={{ step, total: 3 }} onAnswer={() => undefined} />
        : <FirstRunFollowUp question={step === 2 ? 'role' : 'destination'} step={step} total={3} onAnswer={() => undefined} onBack={() => undefined} />));
    const header = root.container.queryAll(n => n.props.testID === 'onboarding-progress-header')[0];
    const scroll = root.container.queryAll(n => n.props.contentContainerStyle !== undefined)[0];
    expect(scroll).toBeDefined();
    expect(header.parent).toBe(scroll.parent);
    expect(header.parent!.children.indexOf(header)).toBeLessThan(header.parent!.children.indexOf(scroll));
    expect(StyleSheet.flatten(header.props.style).backgroundColor).toBe(StyleSheet.flatten(header.parent!.props.style).backgroundColor);
    expect(StyleSheet.flatten(scroll.props.style)).toMatchObject({ flex: 1 });
    expect(scroll.queryAll(n => n.props.testID === 'onboarding-progress-header')).toHaveLength(0);
});

test('question 1 without progress keeps its old look', async () => {
    await act(async () => root.render(<FirstRunQuestion onAnswer={() => undefined} />));
    expect(hasText(t('onboarding.progress', { current: 1, total: 3 }))).toBe(false);
    expect(root.container.queryAll(n => n.props.testID === 'onboarding-progress-on' || n.props.testID === 'onboarding-progress-off')).toHaveLength(0);
});

test('the pre-sign-in goal question is step 1 of the same three', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'components', 'PreAuthOneQuestion.tsx'), 'utf8');
    expect(src).toMatch(/<FirstRunQuestion[^>]*progress=\{\{ step: 1, total: TOTAL \}\}/);
});

test.each(['light', 'dark', 'oled'] as const)('all five goal rows use one neutral surface and distinct icons in %s', async theme => {
    const settings = { ...DEFAULT_APPEARANCE, theme };
    const palette = tokensForScheme(theme === 'light' ? 'light' : 'dark', settings);
    await act(async () => root.render(<AppearanceContext.Provider value={settings}><FirstRunQuestion onAnswer={() => undefined} /></AppearanceContext.Provider>));
    const cards = root.container.queryAll(n => n.props.testID === 'onboarding-choice-row');
    expect(cards).toHaveLength(5);
    const styles = cards.map(card => StyleSheet.flatten(card.props.style));
    expect(new Set(styles.map(style => style.backgroundColor))).toEqual(new Set([palette.bgElevated1]));
    expect(new Set(styles.map(style => style.borderColor))).toEqual(new Set([palette.borderSubtle]));
    expect(styles.every(style => style.borderWidth === StyleSheet.hairlineWidth && style.borderRadius === ds.radius.lg)).toBe(true);
    expect(new Set(Object.values(GOAL_CHOICE_ICON)).size).toBe(5);
    expect(GOAL_CHOICE_ICON['edit-video']).toBe('film');
    expect(GOAL_CHOICE_ICON['edit-music']).toBe('waveform');
    expect(GOAL_CHOICE_ICON['edit-video']).not.toBe(GOAL_CHOICE_ICON['edit-music']);
});

test.each(['row', 'tile'] as const)('a selected %s keeps its neutral surface and checked state with a two-point accent border', async layout => {
    const settings = { ...DEFAULT_APPEARANCE, theme: 'light' as const };
    const palette = tokensForScheme('light', settings);
    await act(async () => root.render(<AppearanceContext.Provider value={settings}>
        <OnboardingChoice label="Video" icon="video" layout={layout} index={0} selected onPress={() => undefined} />
    </AppearanceContext.Provider>));
    const card = root.container.queryAll(n => n.props.testID === `onboarding-choice-${layout}`)[0];
    expect(card.props.accessibilityState.checked).toBe(true);
    expect(StyleSheet.flatten(card.props.style)).toMatchObject({ backgroundColor: palette.bgElevated1, borderWidth: 2, borderColor: palette.accent });
    const badge = card.queryAll(n => n.props.testID === 'onboarding-choice-icon')[0];
    expect(StyleSheet.flatten(badge.props.style)).toMatchObject({ backgroundColor: palette.surface, borderRadius: ds.radius.md });
    expect(StyleSheet.flatten(badge.props.style).borderWidth ?? 0).toBe(0);
    const label = card.queryAll(n => n.props.testID === 'onboarding-choice-label')[0];
    expect(StyleSheet.flatten(label.props.style).color).toBe(palette.textPrimary);
});

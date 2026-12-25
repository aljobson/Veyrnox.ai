import { act } from 'react';
import { AccessibilityInfo, Linking, StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Preview from '../src/app/preview';
import { fetchTitlesPage, type CinemaTitle } from '../src/lib/cinema';
import { fetchPresets, presetPrice, type Preset } from '../src/lib/presets';
import { setLocaleFromDevice, t } from '../src/lib/i18n';

jest.setTimeout(20000);

const mockPush = jest.fn(), mockReplace = jest.fn(), mockBack = jest.fn();
jest.mock('expo-router', () => ({
    Redirect: () => null,
    useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack, canGoBack: () => true }),
}));
jest.mock('expo-image', () => ({ Image: (props: object) => require('react').createElement(require('react-native').View, { ...props, testID: 'preview-image' }) }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 10, bottom: 20, left: 0, right: 0 }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ status: 'signedOut' }) }));
jest.mock('../src/lib/launchSplash', () => ({ useReleaseLaunchSplash: jest.fn() }));
jest.mock('../src/lib/analytics/events', () => ({ captureEvent: jest.fn() }));
jest.mock('../src/lib/crash', () => ({ captureIssue: jest.fn() }));
jest.mock('../src/lib/signupDraft', () => ({ firstRunEnabled: () => false }));
jest.mock('../src/lib/preAuthOnboarding', () => ({ reopenPreAuthOnboarding: jest.fn(async () => true) }));
jest.mock('../src/lib/presets', () => ({ ...jest.requireActual('../src/lib/presets'), fetchPresets: jest.fn() }));
jest.mock('../src/lib/cinema', () => ({ ...jest.requireActual('../src/lib/cinema'), fetchTitlesPage: jest.fn() }));

const preset: Preset = {
    id: 'hero', title: 'Action Hero Strut', category: 'STYLE', modelId: 'video-model', modelName: 'Veo Fast', modality: 'image-to-video',
    prompt: 'Walk toward the camera like an action hero.', needs: 'Add one portrait photo.', durationSeconds: 10, credits: 27,
    available: true, isNew: false, previewUrl: null, posterUrl: 'https://example.test/hero.webp',
};
const title: CinemaTitle = {
    id: 'film', contentType: 'FILM', rootId: null, seriesTitle: null, language: 'en', aiDisclosures: [], title: 'Lemonade',
    synopsis: 'A musician finds an unexpected audience.', creator: 'Vey Studio', creatorUsername: 'veystudio', episodeCount: 0,
    durationSeconds: 125, publishedAt: '2026-01-01T00:00:00Z', categories: ['music'],
};

let root: Root;
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
const nodes = () => root.container.queryAll(() => true);
const button = (label: string) => nodes().find(node => node.props.accessibilityLabel === label && node.props.onClick);
const press = async (label: string) => { await act(async () => { button(label)!.props.onClick(event); await Promise.resolve(); }); };
const pressTab = async (index: number) => { const tabs = nodes().filter(node => node.props.accessibilityRole === 'tab'); await act(async () => { tabs[index].props.onClick(event); await Promise.resolve(); }); };
const hasText = (value: string) => nodes().some(node => node.children.includes(value));
const renderedAndAccessibleText = () => nodes().flatMap(node => [
    ...node.children.filter((child): child is string => typeof child === 'string'),
    ...['accessibilityLabel', 'accessibilityHint'].map(key => node.props[key]).filter((value): value is string => typeof value === 'string'),
]).join('\n');
const mount = async () => { await act(async () => { root.render(<Preview />); await Promise.resolve(); await Promise.resolve(); }); };

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
    jest.clearAllMocks();
    setLocaleFromDevice(['en']);
    jest.mocked(fetchPresets).mockResolvedValue([preset]);
    jest.mocked(fetchTitlesPage).mockResolvedValue({ titles: [title], next: null });
});
afterEach(async () => { await act(async () => root.unmount()); });

test('template and Cinema cards reveal public details before their protected sign-in actions', async () => {
    await mount();
    await press(`${preset.title}, ${presetPrice(preset)}`);
    expect(hasText(preset.prompt)).toBe(true);
    expect(hasText(t('preview.signInToUse'))).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
    await press(t('preview.signInToUse'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'preview' } });

    mockPush.mockClear();
    await pressTab(1);
    await press(title.title);
    expect(hasText(title.synopsis)).toBe(true);
    expect(hasText(t('preview.signInToWatch'))).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
    await press(t('preview.signInToWatch'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'preview' } });
});

test('recognized source language is labelled only when it differs from the app language', async () => {
    setLocaleFromDevice(['fr']);
    jest.mocked(fetchTitlesPage).mockResolvedValue({ titles: [{ ...title, language: 'en-US' }], next: null });
    await mount();
    await press(`${preset.title}, ${presetPrice(preset)}`);
    expect(hasText(t('preview.originalLanguage', { value1: 'English' }))).toBe(true);
    await pressTab(1);
    await press(title.title);
    expect(hasText(t('preview.originalLanguage', { value1: 'English' }))).toBe(true);
});

test.each([null, 'unknown'])('same, missing or unrecognized source language makes no language claim (%s)', async language => {
    jest.mocked(fetchTitlesPage).mockResolvedValue({ titles: [{ ...title, language }], next: null });
    await mount();
    await press(`${preset.title}, ${presetPrice(preset)}`);
    expect(nodes().filter(node => node.props.testID === 'preview-source-language')).toHaveLength(0);
    await pressTab(1);
    await press(title.title);
    expect(nodes().filter(node => node.props.testID === 'preview-source-language')).toHaveLength(0);
});

test('Cinema makes only parsed credential-free HTTPS targets into user-pressed links', async () => {
    const synopsis = 'Licence https://licence.example/path). Ignore http://plain.example, javascript:alert(1), data:text/plain,no, https://user:pass@evil.example/x, wordhttps://hidden.example and https://%.';
    jest.mocked(fetchTitlesPage).mockResolvedValue({ titles: [{ ...title, synopsis }], next: null });
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await mount();
    await pressTab(1);
    await press(title.title);
    expect(open).not.toHaveBeenCalled();
    const links = nodes().filter(node => node.props.accessibilityRole === 'link');
    expect(links).toHaveLength(1);
    expect(links[0].props.accessibilityLabel).toBe(t('preview.licenceLink', { value1: 'licence.example' }));
    expect(renderedAndAccessibleText()).toContain('http://plain.example');
    expect(renderedAndAccessibleText()).toContain('javascript:alert(1');
    expect(renderedAndAccessibleText()).toContain('https://user:pass@evil.example/x');
    expect(renderedAndAccessibleText()).toContain('wordhttps://hidden.example');
    await act(async () => links[0].props.onClick(event));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('https://licence.example/path');
    open.mockRestore();
});

test('visible loading copy is announced once and is distinct from empty, error and poster failure', async () => {
    jest.mocked(fetchPresets).mockReturnValue(new Promise(() => undefined));
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await mount();
    expect(hasText(t('preview.loading.templates'))).toBe(true);
    expect(nodes().find(node => node.children.includes(t('preview.loading.templates')))!.props.accessibilityLiveRegion).toBe('polite');
    expect(hasText(t('preview.templates.empty'))).toBe(false);
    expect(hasText(t('preview.error'))).toBe(false);
    expect(hasText(t('preview.posterUnavailable'))).toBe(false);
    expect(announce).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<Preview />));
    expect(announce).toHaveBeenCalledTimes(1);
    announce.mockRestore();
});

test('a flagged private template shows neutral copy and only its CTA navigates to sign-in', async () => {
    const token = '[[template-prompt:hero]]';
    jest.mocked(fetchPresets).mockResolvedValue([{ ...preset, prompt: token, sourcePrompt: token, sourcePromptOrigin: 'community-source-exact', promptPrivate: true }]);
    await mount();
    await press(`${preset.title}, ${presetPrice(preset)}`);
    expect(hasText(t('preview.promptPrivate'))).toBe(true);
    expect(renderedAndAccessibleText()).not.toContain(token);
    expect(mockPush).not.toHaveBeenCalled();
    await press(t('preview.signInToUse'));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'preview' } });
});

test('an unflagged canonical media token is never rendered or exposed to accessibility', async () => {
    const token = '<<<image_1>>>';
    const tokenPrompt = `Replace the subject with ${token}.`;
    jest.mocked(fetchPresets).mockResolvedValue([{ ...preset, prompt: tokenPrompt }]);
    await mount();
    await press(`${preset.title}, ${presetPrice(preset)}`);
    expect(hasText(t('preview.promptPrivate'))).toBe(true);
    expect(renderedAndAccessibleText()).not.toContain(token);
    expect(renderedAndAccessibleText()).not.toContain(tokenPrompt);
    expect(mockPush).not.toHaveBeenCalled();
});

test('a Templates failure does not contaminate Cinema and Retry reloads only Templates', async () => {
    jest.mocked(fetchPresets).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([preset]);
    await mount();
    expect(hasText(t('preview.error'))).toBe(true);
    await pressTab(1);
    expect(hasText(title.title)).toBe(true);
    expect(hasText(t('preview.error'))).toBe(false);
    await pressTab(0);
    await press(t('preview.retry'));
    expect(hasText(preset.title)).toBe(true);
    expect(fetchPresets).toHaveBeenCalledTimes(2);
    expect(fetchTitlesPage).toHaveBeenCalledTimes(1);
});

test('a Cinema failure does not contaminate Templates and Retry reloads only Cinema', async () => {
    jest.mocked(fetchTitlesPage).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ titles: [title], next: null });
    await mount();
    expect(hasText(preset.title)).toBe(true);
    expect(hasText(t('preview.error'))).toBe(false);
    await pressTab(1);
    expect(hasText(t('preview.error'))).toBe(true);
    await press(t('preview.retry'));
    expect(hasText(title.title)).toBe(true);
    expect(fetchTitlesPage).toHaveBeenCalledTimes(2);
    expect(fetchPresets).toHaveBeenCalledTimes(1);
});

test('both tabs distinguish a successful empty response from loading and failure', async () => {
    jest.mocked(fetchPresets).mockResolvedValue([]);
    jest.mocked(fetchTitlesPage).mockResolvedValue({ titles: [], next: null });
    await mount();
    expect(hasText(t('preview.templates.empty'))).toBe(true);
    expect(hasText(t('preview.error'))).toBe(false);
    await pressTab(1);
    expect(hasText(t('preview.cinema.empty'))).toBe(true);
    expect(hasText(t('preview.error'))).toBe(false);
});

test('poster errors remove the failed image while preserving the card title and metadata', async () => {
    await mount();
    const image = nodes().find(node => node.props.testID === 'preview-image' && node.props.accessibilityLabel === preset.title)!;
    await act(async () => image.props.onError());
    expect(nodes().some(node => node.props.testID === 'preview-image' && node.props.accessibilityLabel === preset.title)).toBe(false);
    expect(hasText(preset.title)).toBe(true);
    expect(hasText(presetPrice(preset))).toBe(true);
    expect(hasText(t('preview.posterUnavailable'))).toBe(true);
});

test('rendered chrome keeps safe-area clearance, 48pt Back, balanced wrapping tabs and a scrollable footer', async () => {
    await mount();
    const back = button(t('preview.back'))!;
    expect(StyleSheet.flatten(back.props.style)).toMatchObject({ width: 48, height: 48, minWidth: 48, minHeight: 48 });
    const tabs = nodes().filter(node => node.props.accessibilityRole === 'tab');
    expect(tabs).toHaveLength(2);
    expect(tabs.map(node => StyleSheet.flatten(node.props.style).minHeight)).toEqual([60, 60]);
    const tabText = nodes().filter(node => [t('preview.tab.templates'), t('preview.tab.cinema')].some(label => node.children.includes(label)) && node.props.numberOfLines === 2);
    expect(tabText).toHaveLength(2);
    for (const label of tabText) {
        const style = StyleSheet.flatten(label.props.style);
        expect(style).toMatchObject({ lineHeight: 22, textAlign: 'center' });
        // iPhone draws text at the top of a box taller than its lines, so the label takes its own height and the button centres it.
        expect(style.minHeight).toBeUndefined();
        expect(style.height).toBeUndefined();
        expect(label.props.maxFontSizeMultiplier).toBeUndefined();
    }
    const list = nodes().find(node => node.props.contentContainerStyle !== undefined && node.queryAll(child => child.props.accessibilityLabel === t('preview.signIn')).length > 0)!;
    expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom).toBe(36);
    const screen = nodes().find(node => StyleSheet.flatten(node.props.style)?.paddingTop === 10)!;
    expect(StyleSheet.flatten(screen.props.style)).toMatchObject({ paddingTop: 10, paddingLeft: 0, paddingRight: 0 });
});

// Template pictures are phone-shaped with the head near the top; Cinema posters are 16:9.
test('a card is as tall as its pictures need, and a crop never starts at the head', async () => {
    const shown = () => {
        const image = nodes().find(node => node.props.testID === 'preview-image')!;
        return { position: image.props.contentPosition, shape: StyleSheet.flatten(image.parent!.props.style).aspectRatio };
    };
    await mount();
    expect(shown()).toEqual({ position: 'top', shape: 4 / 5 });
    await pressTab(1);
    expect(shown()).toEqual({ position: 'top', shape: 16 / 9 });
});

test('on a wide screen the tabs, cards and Sign in share one centred column', async () => {
    await mount();
    const capped = nodes().flatMap(node => [node.props.style, node.props.contentContainerStyle]).map(style => StyleSheet.flatten(style)).filter(style => style?.maxWidth);
    expect(capped).toHaveLength(2); // the tab row, and the list that holds the heading, the cards and Sign in
    for (const style of capped) expect(style).toMatchObject({ width: '100%', maxWidth: 512, alignSelf: 'center', padding: 16 });
});

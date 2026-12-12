import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Help from '../src/app/(app)/help';
import { AppearanceContext } from '../src/components/ui';
import { LEGAL_LINKS, SUPPORT_EMAIL } from '../src/lib/account';
import { t } from '../src/lib/i18n';
import { rawText } from '../src/lib/i18n/translate';
import { DEFAULT_APPEARANCE, VIVID_HUES, tokensForScheme, vividHue } from '../src/theme';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
    useRouter: () => ({ push: mockPush }),
    Stack: { Screen: () => null },
    Link: ({ children, href }: any) => require('react').cloneElement(children, { onPress: () => mockPush(href) }),
}));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView];
let root: Root;
const show = async (theme: 'light' | 'dark') => act(async () => root.render(<AppearanceContext.Provider value={{ ...DEFAULT_APPEARANCE, theme }}><Help /></AppearanceContext.Provider>));
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    root = createRoot();
    await show('dark');
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

const control = (label: string) => root.container.queryAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === rawText(label))[0];
const press = async (label: string) => act(async () => control(label).props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));

const destinations = (): [string, string][] => [
    [t('helpGuides.title'), '/guides'],
    [t('help.emailsupport', { value1: SUPPORT_EMAIL }), `mailto:${SUPPORT_EMAIL}`],
    [t('help.openchat'), '/chat'],
    [t('help.contentdecisionsandappeals'), '/appeals'],
    [t('help.reportaproblemorcontent'), '/report'],
    ...LEGAL_LINKS.map((link): [string, string] => [link.label, link.route]),
];

// The owner asked for Help without colour: plain rows, in light and dark.
test.each(['light', 'dark'] as const)('Help shows plain rows with no feature colour in %s mode', async theme => {
    await show(theme);
    const neutral = tokensForScheme(theme, { ...DEFAULT_APPEARANCE, theme });
    const hues = new Set(VIVID_HUES.flatMap(hue => { const { fill, glow, edge } = vividHue(hue, theme); return [fill, glow, edge]; }));
    const flat = (node: { props: any }) => RN.StyleSheet.flatten(node.props.style) ?? {};
    for (const node of root.container.queryAll(() => true)) {
        const style = flat(node);
        for (const value of [style.backgroundColor, style.borderColor, style.color, style.tintColor, node.props.tintColor]) expect(hues.has(value)).toBe(false);
    }
    const rows = root.container.queryAll(node => node.props.accessibilityRole === 'button');
    expect(rows.map(node => node.props.accessibilityLabel)).toEqual(destinations().map(([label]) => rawText(label)));
    for (const row of rows) {
        expect(flat(row).backgroundColor).toBeUndefined();
        expect(flat(row).borderColor).toBe(neutral.borderSubtle);
        const words = row.queryAll(node => node.type === 'Text' && flat(node).color !== undefined);
        expect(words.length).toBeGreaterThan(0);
        for (const word of words) expect(flat(word).color).toBe(neutral.textPrimary);
    }
});

test('every Help row still opens its own route or the fixed support mail', async () => {
    const open = jest.spyOn(RN.Linking, 'openURL').mockResolvedValue(undefined as never);
    for (const [label, target] of destinations()) {
        jest.clearAllMocks();
        await press(label);
        if (target.startsWith('mailto:')) {
            expect(open.mock.calls).toEqual([[target]]);
            expect(mockPush).not.toHaveBeenCalled();
        } else {
            expect(mockPush.mock.calls).toEqual([[target]]);
            expect(open).not.toHaveBeenCalled();
        }
    }
});

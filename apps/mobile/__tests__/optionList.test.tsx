import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { OptionChip } from '../src/components/create/OptionChip';
import { OptionChoices, OptionList, useOptionLists } from '../src/components/create/OptionList';
import { KeyboardFormScrollView } from '../src/components/KeyboardFormScrollView';
import { ShowInFormContext } from '../src/components/KeyboardFocusContext';
import { t } from '../src/lib/i18n';

// Al, 2026-12-25: "when i click the shape to change it from 9:16 it takes me to a second page". Choices open on the page.
void [RN.View, RN.Text, RN.Pressable, RN.Modal];
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let mockReduced = false;
jest.mock('../src/components/ui/useReducedMotion', () => ({ ...jest.requireActual('../src/components/ui/useReducedMotion'), useReducedMotionResolved: () => mockReduced }));

let root: Root;
const all = (test: (props: any) => boolean) => root.container.queryAll(n => test(n.props));
const chip = (label: string) => all(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel).startsWith(label)).at(-1)!;
const radio = (label: string) => all(p => p.accessibilityRole === 'radio' && p.accessibilityLabel === label).at(-1)!;
const lists = () => all(p => p.testID === 'option-list');
const press = (node: any) => act(async () => { node.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
const SHAPES = ['9:16', '16:9', '1:1'];

function Shape({ name = 'Shape', stays = false, onPick, nested = false }: { name?: string; stays?: boolean; onPick?: (value: string) => void; nested?: boolean }) {
    const own = useOptionLists<'shape'>(), list = own.list('shape');
    return <>
        <OptionChip icon="expand" setting={name} value="9:16" {...own.opener('shape')} />
        <OptionList title={name} {...list} stays={stays}>
            <OptionChoices label={name} value="9:16" choices={SHAPES.map(value => ({ value, label: value, disabled: value === '1:1' }))}
                onPick={value => { onPick?.(value); if (!stays) list.onClose(); }} />
            {nested ? <Shape name="Inside" /> : null}
        </OptionList>
    </>;
}
const draw = (node: React.ReactNode) => act(async () => root.render(<>{node}</>));
beforeEach(() => { mockReduced = false; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('a chip opens its choices on the page, says so, and a choice changes the value and closes them', async () => {
    const picked = jest.fn();
    await draw(<Shape onPick={picked} />);
    expect(chip('Shape').props.accessibilityState.expanded).toBe(false);
    expect(lists()).toHaveLength(0);

    await press(chip('Shape'));
    expect(chip('Shape').props.accessibilityState.expanded).toBe(true);
    expect(lists()).toHaveLength(1);
    expect(root.container.queryAll(n => n.type === 'RCTModalHostView' || n.type === 'Modal')).toHaveLength(0);
    expect(radio('9:16').props.accessibilityState).toMatchObject({ checked: true });
    expect(radio('16:9').props.accessibilityState).toMatchObject({ checked: false });
    expect(radio('1:1').props.accessibilityState).toMatchObject({ disabled: true });
    expect(all(p => p.accessibilityRole === 'radiogroup' && p.accessibilityLabel === 'Shape').length).toBeGreaterThan(0);

    await press(radio('16:9'));
    expect(picked).toHaveBeenCalledWith('16:9');
    expect(lists()).toHaveLength(0);
});

test('a second press on the chip closes the choices and changes nothing', async () => {
    const picked = jest.fn();
    await draw(<Shape onPick={picked} />);
    await press(chip('Shape')); await press(chip('Shape'));
    expect(lists()).toHaveLength(0); expect(picked).not.toHaveBeenCalled();
});

test('a list with several settings stays open after a choice and has a Close button', async () => {
    await draw(<Shape stays />);
    await press(chip('Shape')); await press(radio('16:9'));
    expect(lists()).toHaveLength(1);
    await press(chip(t('common.close')));
    expect(lists()).toHaveLength(0);
});

test('opening one list closes another part of the page\'s list, but never the list it is inside', async () => {
    await draw(<><Shape name="First" /><Shape name="Second" stays nested /></>);
    await press(chip('First')); await press(chip('Second'));
    expect(lists()).toHaveLength(1);
    expect(chip('First').props.accessibilityState.expanded).toBe(false);
    await press(chip('Inside'));
    expect(chip('Second').props.accessibilityState.expanded).toBe(true);
    expect(lists()).toHaveLength(2);
    await press(chip('First'));
    expect(lists()).toHaveLength(1);
});

test('the list fades in, and appears at once with reduced motion', async () => {
    const fades = () => all(p => p.entering !== undefined).length;
    await draw(<Shape />); await press(chip('Shape'));
    expect(fades()).toBeGreaterThan(0);
    await act(async () => root.unmount()); root = createRoot(); mockReduced = true;
    await draw(<Shape />); await press(chip('Shape'));
    expect(lists()).toHaveLength(1); expect(fades()).toBe(0);
});

test('every choice is a 44pt target', async () => {
    await draw(<Shape />); await press(chip('Shape'));
    for (const value of SHAPES) {
        const style = RN.StyleSheet.flatten(radio(value).props.style);
        expect(style.minHeight).toBeGreaterThanOrEqual(44); expect(style.minWidth).toBeGreaterThanOrEqual(44);
    }
});

test('the list is brought into view once, and only after the keyboard has gone', async () => {
    const show = jest.fn(), form = <ShowInFormContext value={show}><Shape /></ShowInFormContext>;
    const laidOut = () => act(async () => { lists()[0].props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 90 } } }); });
    await draw(form); await press(chip('Shape')); await laidOut(); await laidOut();
    expect(show).toHaveBeenCalledTimes(1);

    await press(chip('Shape')); show.mockClear();
    let hidden = () => {};
    jest.spyOn(RN.Keyboard, 'isVisible').mockReturnValue(true);
    const dismiss = jest.spyOn(RN.Keyboard, 'dismiss').mockImplementation(() => {});
    jest.spyOn(RN.Keyboard, 'addListener').mockImplementation(((_name: string, run: () => void) => { hidden = run; return { remove: () => {} }; }) as never);
    await press(chip('Shape')); await laidOut();
    expect(dismiss).toHaveBeenCalled(); expect(show).not.toHaveBeenCalled();
    await act(async () => hidden());
    expect(show).toHaveBeenCalledTimes(1);
});

test('a list asked for again while it is open is brought into view again', async () => {
    const show = jest.fn();
    function Page() {
        const own = useOptionLists<'look'>();
        return <><OptionChip icon="palette" setting="Look" {...own.opener('look')} /><OptionList title="Look" {...own.list('look')} stays>{null}</OptionList>
            <OptionChip icon="palette" setting="From a message" onPress={() => own.show('look')} /></>;
    }
    await draw(<ShowInFormContext value={show}><Page /></ShowInFormContext>);
    await press(chip('From a message'));
    await act(async () => { lists()[0].props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 90 } } }); });
    expect(show).toHaveBeenCalledTimes(1);
    await press(chip('From a message'));
    expect(lists()).toHaveLength(1); expect(show).toHaveBeenCalledTimes(2);
});

test('closing a list puts a screen reader back on the button that opened it, when two buttons open the same list', async () => {
    const focus = jest.spyOn(RN.AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    const refs: Record<string, unknown> = {};
    function Page() {
        const own = useOptionLists<'look'>(), wand = own.opener('look', 'wand'), look = own.opener('look');
        const keep = (name: string, ref: typeof wand.ref) => (node: any) => { if (node) refs[name] = node; if (typeof ref === 'function') ref(node); };
        return <><OptionChip icon="magicWand" setting="Wand" {...wand} ref={keep('wand', wand.ref)} /><OptionChip icon="palette" setting="Look" {...look} ref={keep('look', look.ref)} />
            <OptionList title="Look" {...own.list('look')} stays>{null}</OptionList></>;
    }
    await draw(<Page />);
    for (const [name, label] of [['wand', 'Wand'], ['look', 'Look']]) {
        await press(chip(label)); await press(chip(t('common.close')));
        expect(focus.mock.calls.at(-1)![0]).toBe(refs[name]);
    }
});

test('a form scrolls up to a list above what is in view, down to one below it, and not for one in view', async () => {
    const VIEW = { top: 100, height: 400 }, SCROLLED = 600, view = RN.ScrollView.prototype as any, scrollTo = jest.fn();
    let show!: (node: any) => void;
    view.measureInWindow = (done: any) => done(0, VIEW.top, 390, VIEW.height); view.scrollTo = scrollTo;
    view.getInnerViewRef = () => ({ measureInWindow: (done: any) => done(0, VIEW.top - SCROLLED) });
    await draw(<KeyboardFormScrollView><ShowInFormContext.Consumer>{value => { show = value!; return null; }}</ShowInFormContext.Consumer></KeyboardFormScrollView>);
    const at = (y: number, height: number) => { scrollTo.mockClear(); show({ measureInWindow: (done: any) => done(0, y, 390, height) }); return scrollTo.mock.calls[0]?.[0].y; };
    expect(at(-200, 150)).toBe(SCROLLED - 316);
    expect(at(450, 150)).toBe(SCROLLED + 116);
    expect(at(450, 900)).toBe(SCROLLED + 334);
    expect(at(200, 100)).toBeUndefined();
});

// A covering panel is for big content only. Adding a screen here is a decision, not a habit: a short choice opens on the page.
test('only big content still opens in a covering option panel', () => {
    const src = join(__dirname, '../src');
    const files = (readdirSync(src, { recursive: true }) as string[]).filter(file => file.endsWith('.tsx'));
    const covering = files.filter(file => /<(OptionSheet|PickSheet)\b/.test(readFileSync(join(src, file), 'utf8'))).map(file => relative('.', file)).sort();
    expect(covering).toEqual([
        'app/(app)/music/create.tsx', // the lyric proposal: two full texts to compare
        'components/music/MusicLyricTools.tsx', // writing the lyrics with Chat
        'components/music/video/VideoForm.tsx', // the song picker and the storyboard
    ]);
});

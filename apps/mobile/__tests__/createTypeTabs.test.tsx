import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { CreateTypeTabs, createTypeLabel, type CreateType } from '../src/components/create/CreateTypeTabs';
import { chooseLocale, t } from '../src/lib/i18n';

let mockReduced = false;
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => mockReduced, useReducedMotionResolved: () => mockReduced }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.Image];
let root: Root;
let scrollTo: jest.SpyInstance;
const ORDER: CreateType[] = ['image', 'video', 'musicVideo', 'song'];
const all = () => root.container.queryAll(() => true);
const tabs = () => all().filter(n => n.props.accessibilityRole === 'tab');
const names = () => tabs().map(n => n.props.accessibilityLabel);
const words = () => tabs().map(tab => tab.queryAll(n => n.children.some(c => typeof c === 'string' && c.length > 0)).flatMap(n => n.children).filter(c => typeof c === 'string')[0]);
const show = (value: CreateType) => act(async () => root.render(<CreateTypeTabs value={value} onChange={jest.fn()} />));
const layout = (x: number, width: number) => ({ nativeEvent: { layout: { x, y: 0, width, height: 44 } } });
/** Four tabs of 200 in a row of 800, seen through a window of 400. `rtl`: the first tab is at the right end. */
const measure = (rtl = false) => act(async () => {
    const list = all().find(n => n.props.accessibilityRole === 'tablist')!;
    list.props.onLayout(layout(0, 400)); list.props.onContentSizeChange(800, 44);
    tabs().forEach((tab, i) => tab.props.onLayout(layout((rtl ? 3 - i : i) * 200, 200)));
});
const last = () => scrollTo.mock.calls.at(-1)?.[0];

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockReduced = false;
    scrollTo = jest.spyOn(RN.ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo').mockImplementation(() => {});
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); chooseLocale('en'); });

test.each([['image', 0], ['video', 100], ['musicVideo', 300], ['song', 400]] as const)('opened on %s the row jumps to it, inside its ends', async (value, x) => {
    await show(value); await measure();
    expect(last()).toEqual({ x, animated: false });
});
test('in Arabic the last tab is at the left end', async () => {
    await show('song'); await measure(true);
    expect(last()).toEqual({ x: 0, animated: false });
});
test.each([[false, true], [true, false]])('another choice moves the row: reduced motion %s, animated %s', async (reduced, animated) => {
    mockReduced = reduced;
    await show('image'); await measure(); await show('song');
    expect(last()).toEqual({ x: 400, animated });
});
test('the sentences keep their own capitals, and only Image and Video get one', async () => {
    await show('image');
    expect(words()).toEqual(['Image', 'Video', 'Create an AI Music Video', 'Create a Song']); expect(names()).toEqual(words());
    for (const node of tabs().flatMap(tab => tab.queryAll(() => true))) expect(RN.StyleSheet.flatten(node.props.style)?.textTransform).toBeUndefined();
});
test.each([['de', 'Bild', 'Ein KI-Musikvideo erstellen'], ['fr', 'Image', 'Créer un clip musical avec l’IA'], ['ru', 'Изображение', 'Создать музыкальное ИИ-видео'], ['ar', 'صورة', 'إنشاء فيديو موسيقي بالذكاء الاصطناعي']] as const)('in %s too', (locale, image, musicVideo) => {
    chooseLocale(locale);
    expect(createTypeLabel('image')).toBe(image); expect(createTypeLabel('musicVideo')).toBe(musicVideo);
    expect(ORDER.map(createTypeLabel).slice(2)).toEqual([t('create.goal.musicVideo'), t('create.goal.song')]);
});

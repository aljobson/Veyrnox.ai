import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { CreateTypeTabs, createTypeLabel, type CreateType } from '../src/components/create/CreateTypeTabs';
import { chooseLocale, t } from '../src/lib/i18n';

void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.Image];
let root: Root;
const ORDER: CreateType[] = ['image', 'video', 'musicVideo', 'song'];
const all = () => root.container.queryAll(() => true);
const menu = () => all().find(n => n.props.testID === 'create-type-menu')!;
const items = () => all().filter(n => n.props.accessibilityRole === 'menuitem');
const names = () => items().map(n => n.props.accessibilityLabel);
const press = (node: { props: Record<string, any> }) => act(async () => { node.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
const onChange = jest.fn(), onStudio = jest.fn();
const show = (props: Partial<Parameters<typeof CreateTypeTabs>[0]> = {}) => act(async () => root.render(<CreateTypeTabs value="image" onChange={onChange} {...props} />));

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); jest.clearAllMocks(); });
afterEach(async () => { await act(async () => root.unmount()); chooseLocale('en'); });

test('closed, it names the current choice; open, every choice is listed at once and nothing scrolls sideways', async () => {
    await show();
    expect(menu().props.accessibilityState).toMatchObject({ expanded: false });
    expect(menu().props.accessibilityValue).toMatchObject({ text: 'Image' });
    expect(items()).toHaveLength(0);
    await press(menu());
    expect(menu().props.accessibilityState).toMatchObject({ expanded: true });
    expect(names()).toEqual(['Image', 'Video', 'Create an AI Music Video', 'Create a Song']);
    expect(items().map(n => n.props.accessibilityState?.selected)).toEqual([true, false, false, false]);
    expect(all().some(n => n.props.horizontal)).toBe(false);
});
test('Create a Song is two presses away and the menu closes behind it', async () => {
    await show(); await press(menu()); await press(items()[3]);
    expect(onChange).toHaveBeenCalledWith('song');
    expect(items()).toHaveLength(0);
});
test('pressing the current choice only closes the menu', async () => {
    await show(); await press(menu()); await press(items()[0]);
    expect(onChange).not.toHaveBeenCalled();
    expect(items()).toHaveLength(0);
});
test('the Music Studio is in the menu when it is offered', async () => {
    await show({ onStudio }); await press(menu());
    expect(names().at(-1)).toBe(t('beat.title'));
    await press(items().at(-1)!);
    expect(onStudio).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
});
test('a run that starts while the menu is open closes it', async () => {
    await show(); await press(menu()); await show({ disabled: true });
    expect(items()).toHaveLength(0);
    expect(menu().props.accessibilityState).toMatchObject({ disabled: true });
});
test.each([['de', 'Bild', 'Ein KI-Musikvideo erstellen'], ['fr', 'Image', 'Créer un clip musical avec l’IA'], ['ru', 'Изображение', 'Создать музыкальное ИИ-видео'], ['ar', 'صورة', 'إنشاء فيديو موسيقي بالذكاء الاصطناعي']] as const)('in %s too', (locale, image, musicVideo) => {
    chooseLocale(locale);
    expect(createTypeLabel('image')).toBe(image); expect(createTypeLabel('musicVideo')).toBe(musicVideo);
    expect(ORDER.map(createTypeLabel).slice(2)).toEqual([t('create.goal.musicVideo'), t('create.goal.song')]);
});

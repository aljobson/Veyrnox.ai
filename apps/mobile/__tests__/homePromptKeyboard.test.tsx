import { act } from 'react';
import { Keyboard } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { HomePrompt } from '../src/components/home/HomePrompt';
import { t } from '../src/lib/i18n';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../src/components/home/PromptRing', () => ({ PromptRing: ({ children }: { children: React.ReactNode }) => children }));

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; mockPush.mockClear(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

const press = async (label: string) => {
    const [node] = root.container.queryAll((n) => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
    await act(async () => { node.props.onClick({ stopPropagation: () => undefined }); });
};

test('starting from the home prompt closes the keyboard before opening the next screen', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    await act(async () => root.render(<HomePrompt catalog={[]} onStart={() => undefined} />));
    const [field] = root.container.queryAll((n) => typeof n.props.onChangeText === 'function' || typeof n.props.onChange === 'function');
    await act(async () => { (field.props.onChangeText ?? ((v: string) => field.props.onChange({ nativeEvent: { text: v } })))('a red fox'); });
    await press(t('explore.kind.song'));
    await press(t('create.goal.song'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/music/create', params: { templatePrompt: 'a red fox' } });
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(dismiss.mock.invocationCallOrder[0]).toBeLessThan(mockPush.mock.invocationCallOrder[0]);
});

import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { LibraryEmpty } from '../src/components/library/LibraryEmpty';
import { takeRequestedCreateType } from '../src/lib/createType';
import { t } from '../src/lib/i18n';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), Link: ({ children }: { children: unknown }) => children }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));

let root: Root;
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockPush.mockClear();
    takeRequestedCreateType();
    root = createRoot();
    await act(async () => root.render(<LibraryEmpty />));
});
afterEach(async () => { await act(async () => root.unmount()); });
const button = (label: string) => root.container.queryAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label)[0];

test.each(['image', 'video'] as const)('an empty Library offers an %s example that opens Create with its words', async (kind) => {
    const words = t(`create.firstGoal.example.${kind}`);
    await act(async () => { button(`${t(`create.firstGoal.${kind}`)}. ${words}`).props.onClick({ nativeEvent: {} }); });
    expect(takeRequestedCreateType()).toEqual({ type: kind, words });
    expect(mockPush).toHaveBeenCalledWith('/create');
});

test('it still says what is empty and offers a plain way to Create', () => {
    expect(root.container.queryAll((n) => n.children.includes(t('empty.library.title'))).length).toBeGreaterThan(0);
    expect(button(t('empty.library.action'))).toBeDefined();
});

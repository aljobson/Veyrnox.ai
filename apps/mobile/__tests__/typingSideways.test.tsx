import { act, cloneElement, createRef } from 'react';
import { createRoot } from 'test-renderer';
import * as RN from 'react-native';
import { SafeKeyboardFormScrollView } from '../src/components/SafeContentScrollView';
import { CreateComposer } from '../src/components/create/CreateComposer';
import { ChatComposerDeck, COMPOSER_MIN_HEIGHT, composerMaxHeight } from '../src/components/chat/ChatComposerDeck';
import type { ChatModel } from '../src/lib/chat';
import type { ChatImage } from '../src/lib/chatAttach';
import { CHAT_DRAFT_MAX } from '../src/lib/chatLongText';
import { plural, t } from '../src/lib/i18n';

jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: () => {} }) }));
jest.mock('../src/components/HeaderChips', () => ({ headerCreditsOptions: () => ({}) }));

void [RN.View, RN.Text, RN.ScrollView, RN.TextInput, RN.Pressable, RN.Image];
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
let listeners: Record<string, (() => void)[]>;
const PHONE_UPRIGHT = 844, PHONE_SIDEWAYS = 390, TABLET_SIDEWAYS = 820;
const windowHeight = (height: number) => jest.spyOn(RN.Dimensions, 'get').mockReturnValue({ width: 844, height, scale: 3, fontScale: 1 });
const keyboard = (event: 'keyboardDidShow' | 'keyboardDidHide') => act(async () => (listeners[event] ?? []).forEach(run => run()));

beforeEach(() => {
    listeners = {};
    jest.spyOn(RN.Keyboard, 'isVisible').mockReturnValue(false);
    jest.spyOn(RN.Keyboard, 'addListener').mockImplementation(((event: string, run: () => void) => {
        listeners = { ...listeners, [event]: [...(listeners[event] ?? []), run] };
        return { remove: () => {} };
    }) as any);
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

const button = <RN.Text>Create</RN.Text>;
const screens = {
    'the shared form': <SafeKeyboardFormScrollView gutter={16} footer={button}>{null}</SafeKeyboardFormScrollView>,
    'the Create form': <CreateComposer scrollRef={createRef<any>()} footer={button}>{null}</CreateComposer>,
};
const buttonHidden = () => {
    let node: any = root.container.queryAll(n => n.type === 'Text' && n.children.includes('Create'))[0];
    expect(node).toBeDefined();
    for (; node; node = node.parent) if (RN.StyleSheet.flatten(node.props?.style)?.display === 'none') return true;
    return false;
};

describe.each(Object.entries(screens))('%s', (_name, screen) => {
    test('gives the button\'s space to the text while a person types on a phone held sideways', async () => {
        windowHeight(PHONE_SIDEWAYS);
        await act(async () => root.render(screen));
        expect(buttonHidden()).toBe(false);
        await keyboard('keyboardDidShow');
        expect(buttonHidden()).toBe(true);
        await keyboard('keyboardDidHide');
        expect(buttonHidden()).toBe(false);
    });

    test.each([['an upright phone', PHONE_UPRIGHT], ['a tablet held sideways', TABLET_SIDEWAYS]])('keeps the button above the keyboard on %s', async (_device, height) => {
        windowHeight(height);
        await act(async () => root.render(screen));
        await keyboard('keyboardDidShow');
        expect(buttonHidden()).toBe(false);
    });
});

describe('LLM Chat', () => {
    const model = { id: 'm', name: 'Model', maker_label: 'Maker', credits_per_reply: 1, gated: false, options: {} } as ChatModel;
    const noop = () => {};
    const deck = <ChatComposerDeck model={model} options={{ thinking: false, web: false }} draft="words" price={1} canSend sending={false} stopping={false}
        images={[]} imageExtra={null} maxImages={4} placeholder="Ask" onDraft={noop} onModel={noop} onOptions={noop} onLibrary={noop} onPhotos={noop}
        onRemoveImage={noop} onMake={noop} onSend={noop} onStop={noop} />;
    const labelled = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label)[0];
    const box = () => RN.StyleSheet.flatten(labelled(t('chat.composer.message')).props.style);

    test('fits the message box beside Send while a person types on a phone held sideways', async () => {
        windowHeight(PHONE_SIDEWAYS);
        await act(async () => root.render(deck));
        await keyboard('keyboardDidShow');
        // About 88 points are left between the header and the keyboard, and the dock's own edges take 18 of them.
        expect(box().maxHeight).toBeLessThanOrEqual(70);
        expect(box().minHeight).toBeLessThanOrEqual(70);
        expect(labelled(plural('chat.sendPrice', 1))).toBeDefined();
        expect(labelled(t('chat.make.title'))).toBeUndefined();
    });

    test('keeps Send in reach on a phone held sideways once the keyboard closes', async () => {
        windowHeight(PHONE_SIDEWAYS);
        const image = { id: 'i', assetId: 'a', preview: null } as unknown as ChatImage;
        await act(async () => root.render(cloneElement(deck, { draft: '', images: [image] })));
        const within = (node: any, testID: string) => { for (; node; node = node.parent) if (node.props?.testID === testID) return true; return false; };
        const directionOf = (testID: string) => RN.StyleSheet.flatten(root.container.queryAll(n => n.props.testID === testID)[0]?.props.style)?.flexDirection;
        // About 174 points are left between the chat's own bar and the app's tabs: one row of tools, then the box beside Send.
        expect(box().maxHeight).toBeLessThanOrEqual(70);
        expect(directionOf('chat-composer-main')).toBe('row');
        expect(within(labelled(plural('chat.sendPrice', 1)), 'chat-composer-main')).toBe(true);
        // Every tool stays, in one scrolling row above the box, and attached pictures scroll with them.
        const scrollsAbove = (node: any) => { const found: string[] = []; for (node = node?.parent; node; node = node.parent) if (node.props?.horizontal) found.push(node.props.accessibilityLabel); return found; };
        for (const label of [t('chat.make.title'), t('agentStudios.addSubject'), t('chat.attach.imageN', { n: '1' })])
            expect(scrollsAbove(labelled(label))).toEqual([t('chat.composer.setup')]);
        // The line under the box would push it down, and the price is already beside Send.
        expect(root.container.queryAll(n => n.type === 'Text' && n.children.includes(plural('chat.perReply', 1)))).toHaveLength(0);
    });

    test('puts a warning under the message box, not beside Send, on a phone held sideways', async () => {
        windowHeight(PHONE_SIDEWAYS);
        await act(async () => root.render(cloneElement(deck, { draft: 'a'.repeat(CHAT_DRAFT_MAX + 1) })));
        await keyboard('keyboardDidShow');
        const alerts = root.container.queryAll(n => n.type === 'Text' && n.props.accessibilityRole === 'alert');
        expect(alerts).toHaveLength(1);
        const inColumn = (node: any) => { for (; node; node = node.parent) if (node.props?.testID === 'chat-composer-column') return node; return null; };
        expect(inColumn(alerts[0])).not.toBeNull();
        expect(inColumn(alerts[0])).toBe(inColumn(labelled(t('chat.composer.message'))));
        expect(inColumn(labelled(plural('chat.sendPrice', 1)))).toBeNull();
        // One line of text and one line of warning share the space that two lines of text have without it.
        expect(box().maxHeight).toBeLessThanOrEqual(48);
        // The counter would be a second line, and there is no room for one.
        expect(root.container.queryAll(n => n.type === 'Text' && n.props.accessibilityLiveRegion === 'polite')).toHaveLength(0);
    });

    test('keeps the full box and its tools on an upright phone', async () => {
        windowHeight(PHONE_UPRIGHT);
        await act(async () => root.render(deck));
        await keyboard('keyboardDidShow');
        expect(box()).toMatchObject({ minHeight: COMPOSER_MIN_HEIGHT, maxHeight: composerMaxHeight(PHONE_UPRIGHT, true) });
        expect(labelled(t('chat.make.title'))).toBeDefined();
    });
});

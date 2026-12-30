import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { AccountChoices } from '../src/components/publish/AccountChoices';
import { t } from '../src/lib/i18n';
import { accountReason, blockerText, type PostMedia } from '../src/lib/publishCompose';
import type { PublishAccount } from '../src/lib/publish';
import { textOf } from './publishDepthTestHelpers';

void [RN.Pressable, RN.Text, RN.View, RN.StyleSheet];
const account = (id: string, network: string, supportedMedia: string[], extra: Partial<PublishAccount> = {}): PublishAccount => ({
    id, network, displayName: `Studio ${id}`, avatarUrl: null, status: 'active', connectedAt: null, tokenExpiresAt: null, publishingEnabled: true, supportedMedia, ...extra });
const video: PostMedia[] = [{ jobId: 'v', mediaType: 'video' }], image: PostMedia[] = [{ jobId: 'i', mediaType: 'image' }];
const accounts = [account('ig', 'instagram', ['image']), account('tt', 'tiktok', ['image', 'video']), account('yt', 'youtube', ['video']),
    account('th', 'threads', ['image'], { publishingEnabled: false }), account('old', 'linkedin', ['image'], { status: 'expired' }), account('gone', 'facebook', ['image'], { status: 'revoked' })];

let root: Root;
const toggle = jest.fn();
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; toggle.mockClear(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
const show = (items: PostMedia[], selectedIds: string[] = []) => act(async () => root.render(<AccountChoices accounts={accounts} items={items} selectedIds={selectedIds} onToggle={toggle} />));
const chips = () => root.container.queryAll(node => node.props.accessibilityRole === 'button');
const chip = (id: string) => chips().find(node => textOf(node).startsWith(`Studio ${id}`))!;

test('the reason names what stops the account, and there is none when it can post', () => {
    expect(accounts.slice(0, 5).map(a => accountReason(a, video))).toEqual(['noVideo', null, null, 'closed', 'reconnect']);
    expect(accounts.slice(0, 5).map(a => accountReason(a, image))).toEqual([null, null, 'videoOnly', 'closed', 'reconnect']);
    expect(accountReason(account('x', 'twitter', ['image'], { carousel: { min: 2, max: 4, types: ['image'] } }), Array.from({ length: 5 }, () => image[0]))).toBe('files');
});
test('a video leaves image-only accounts in view, disabled, with the reason said aloud', async () => {
    await show(video);
    expect(chips().map(node => textOf(node).slice(0, 9))).toEqual(['Studio tt', 'Studio yt', 'Studio ig', 'Studio th', 'Studio ol']);
    for (const [id, reason] of [['ig', 'noVideo'], ['th', 'closed'], ['old', 'reconnect']]) {
        expect(chip(id).props.accessibilityState).toEqual({ selected: false, disabled: true });
        expect(textOf(chip(id))).toContain(t(`app.publish.accountReason.${reason}`));
        expect(chip(id).props.accessibilityLabel).toContain(t(`app.publish.accountReason.${reason}`));
    }
    expect(chip('tt').props.accessibilityState).toEqual({ selected: false, disabled: false });
});
test('an account chosen before the file changed can still be taken off the post', async () => {
    await show(video, ['ig']);
    expect(chip('ig').props.accessibilityState).toEqual({ selected: true, disabled: false });
    await act(async () => chip('ig').props.onClick({ nativeEvent: {} }));
    expect(toggle).toHaveBeenCalledWith('ig');
});
test('one file is refused by its type, several by their combination', () => {
    expect(blockerText(video, 'twitter')).toBe(t('publishCompose.unsupportedMedia', { name: 'X', kind: t('mediaKind.video') }));
    expect(blockerText([...image, ...video], 'twitter')).toBe(t('app.publish.carousel.blocked', { network: 'X' }));
});

import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { MusicOrderNotice } from '../src/components/music/MusicOrderNotice';
import { t } from '../src/lib/i18n';
import { credits, dateText } from '../src/lib/music/video/text';
void [RN.View, RN.Text, RN.Pressable];
const order = { quoteId: 'price-1234', credits: 18, at: Date.parse('2027-01-02T12:00:00Z') };
const flow = { confirm: jest.fn(async () => {}), startOver: jest.fn() };
const sendAgain = `${t('app.music.video.pending.retry')} · ${credits(18)}`, startOver = t('app.music.suno.startOver');
let root: Root;
const text = (value: string) => root.container.queryAll(n => n.children.includes(value));
const button = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label)[0];
const press = async (label: string) => { await act(async () => button(label).props.onClick({ nativeEvent: {} })); };
const show = async (props: Partial<Parameters<typeof MusicOrderNotice>[0]> = {}) => {
    await act(async () => root.render(<MusicOrderNotice flow={flow} order={order} busy={false} error={null} {...props} />));
};
beforeEach(() => { jest.clearAllMocks(); (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('says when it was pressed, what was ordered and what the same press costs', async () => {
    await show({ words: ['Quiet piano', undefined, '  ', 'Quiet piano', false], lyrics: '[Verse]\nHello' });
    expect(text(t('app.music.suno.order.lost', { when: dateText(order.at) }))).toHaveLength(1);
    expect(text('Quiet piano')).toHaveLength(1); expect(text('Quiet piano')[0].props.selectable).toBe(true);
    await press(t('music.create.submittedLyrics')); expect(text('[Verse]\nHello')).toHaveLength(1);
    await press(sendAgain); expect(flow.confirm).toHaveBeenCalledTimes(1);
});

test('a free order says free, never 0 credits', async () => {
    await show({ order: { ...order, credits: 0 } });
    expect(button(`${t('app.music.video.pending.retry')} · ${t('library.costFree')}`)).toBeDefined();
});

test('while it is being checked neither button can be pressed', async () => {
    await show({ order: { ...order, repeated: true }, busy: true });
    expect(button(t('app.music.video.pending.checking')).props.accessibilityState.disabled).toBe(true);
    expect(button(startOver).props.accessibilityState.disabled).toBe(true);
    expect(text(t('app.music.video.pending.unclear'))).toHaveLength(0);
});

test('starting over appears only after the press was sent again, and asks first', async () => {
    const alert = jest.spyOn(RN.Alert, 'alert').mockImplementation(() => undefined);
    await show(); expect(button(startOver)).toBeUndefined();
    await show({ order: { ...order, repeated: true } }); expect(text(t('app.music.video.pending.unclear'))).toHaveLength(1);
    await press(startOver); expect(flow.startOver).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(startOver, t('app.music.suno.order.startOverWarning'), expect.any(Array));
    const [cancel, confirm] = alert.mock.calls[0][2]!;
    expect(cancel).toEqual({ text: t('acct.cancel'), style: 'cancel' });
    confirm.onPress?.(); expect(flow.startOver).toHaveBeenCalledTimes(1);
});

test('what happens is read out: the lost press, the check, and that it found nothing out', async () => {
    const say = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await show(); await show({ busy: true }); await show({ order: { ...order, repeated: true } });
    expect(say.mock.calls.flat()).toEqual([t('app.music.suno.order.lost', { when: dateText(order.at) }), t('app.music.video.pending.checking'), t('app.music.video.pending.unclear')]);
});

test('a refusal is read out as an error beside the same press', async () => {
    await show({ error: 'Turn on AI in settings.' });
    expect(text('Turn on AI in settings.')).toHaveLength(1); expect(button(sendAgain).props.accessibilityState.disabled).toBe(false);
});

import { t } from '../../src/lib/i18n';
import { videoReceiptAction, type VideoReceiptInput } from '../../src/lib/music/video/videoReceiptAction';
import type { VideoError } from '../../src/lib/music/video/types';
import type { VideoPress } from '../../src/lib/music/video/useVideoPress';
import { quote } from '../fixtures/musicVideo';

// The helper reads only these fields of the press hook.
const press = (over: Partial<{ busy: boolean; held: boolean; unreadable: boolean; error: VideoError | null; pending: unknown[] }> = {}) =>
    ({ busy: false, held: false, unreadable: false, error: null, pending: [], ...over }) as unknown as VideoPress;
const setup = (over: Partial<VideoReceiptInput> = {}) => {
    const onQuote = jest.fn(), onPress = jest.fn(), open = jest.fn(), credits = jest.fn();
    const input: VideoReceiptInput = { quote: quote(), quoting: false, quoteError: null, press: press(), onQuote, onPress,
        pressLabel: t('app.music.video.receipt.make'), canQuote: true, ...over };
    return { action: videoReceiptAction(input, { open, credits }), onQuote, onPress, open, credits };
};

test('no quote yet: the action asks for the price and is disabled until the form is complete', () => {
    const { action, onQuote, onPress } = setup({ quote: null });
    expect(action).toMatchObject({ kind: 'quote', label: t('app.music.video.receipt.review'), credits: null, disabled: false, testID: 'video-quote' });
    action.onPress(); expect(onQuote).toHaveBeenCalledTimes(1); expect(onPress).not.toHaveBeenCalled();
    expect(setup({ quote: null, canQuote: false }).action.disabled).toBe(true);
});
test('a fresh quote buys with the quote credits and nothing else', () => {
    const { action, onPress, onQuote } = setup({ quote: quote({ total_credits: 41 }) });
    expect(action).toMatchObject({ kind: 'buy', label: t('app.music.video.receipt.make'), credits: 41, disabled: false, testID: 'video-press', status: null });
    expect(action.reQuote).toBeUndefined();
    action.onPress(); expect(onPress).toHaveBeenCalledTimes(1); expect(onQuote).not.toHaveBeenCalled();
});
test.each(['quote_expired', 'price_changed'])('%s: the action becomes a new quote, never a buy', code => {
    const { action, onPress, onQuote } = setup({ press: press({ error: { code } as VideoError }) });
    expect(action).toMatchObject({ kind: 'requote', label: t('app.music.video.receipt.again'), disabled: false });
    expect(action.status).toMatchObject({ danger: true });
    action.onPress(); expect(onQuote).toHaveBeenCalledTimes(1); expect(onPress).not.toHaveBeenCalled();
});
test('an unaffordable quote offers Credits plus a re-quote, and no buy', () => {
    const { action, onPress, onQuote, credits } = setup({ quote: quote({ affordable: false, balance: 3 }) });
    expect(action).toMatchObject({ kind: 'credits', label: t('app.music.video.receipt.buyCredits'), disabled: false });
    expect(action.status).toEqual({ text: t('app.music.video.err.insufficient_balance'), danger: true });
    action.onPress(); expect(credits).toHaveBeenCalledTimes(1); expect(onPress).not.toHaveBeenCalled();
    expect(action.reQuote).toBe(onQuote);
    // The server can also refuse a press for balance on a quote it called affordable.
    expect(setup({ press: press({ error: { code: 'insufficient_balance' } as VideoError }) }).action.kind).toBe('credits');
});
test('an unchanged form already bought opens that video: no buy and no re-quote', () => {
    const { action, onPress, onQuote, open } = setup({ boughtAs: 'video-1', press: press({ error: { code: 'quote_expired' } as VideoError }) });
    expect(action).toMatchObject({ kind: 'open', label: t('app.music.video.pending.open'), disabled: false, reQuote: undefined });
    expect(action.status).toEqual({ text: t('app.music.video.pending.bought') });
    action.onPress(); expect(open).toHaveBeenCalledWith('video-1'); expect(onPress).not.toHaveBeenCalled(); expect(onQuote).not.toHaveBeenCalled();
});
test('busy: the buy is disabled and says it is sending, with no price on it', () => {
    const { action } = setup({ press: press({ busy: true }) });
    expect(action).toMatchObject({ kind: 'buy', label: t('app.music.video.receipt.sending'), disabled: true, loading: true });
    // Busy also wins over an error that would otherwise ask for a new quote.
    expect(setup({ press: press({ busy: true, error: { code: 'quote_expired' } as VideoError }) }).action).toMatchObject({ kind: 'buy', disabled: true });
    expect(setup({ quote: null, press: press({ busy: true }) }).action.disabled).toBe(true);
});
test('held or unreadable: nothing can be bought or re-quoted', () => {
    expect(setup({ press: press({ held: true }) }).action).toMatchObject({ kind: 'buy', disabled: true });
    const unreadable = setup({ quote: null, press: press({ held: true, unreadable: true }) }).action;
    expect(unreadable).toMatchObject({ kind: 'quote', disabled: true });
    expect(unreadable.status).toEqual({ text: t('musicVideo.unreadable') });
});

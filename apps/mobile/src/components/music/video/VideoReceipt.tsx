import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Button, Card, Text, useThemedStyles } from '../../ui';
import { t } from '../../../lib/i18n';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { needsNewQuote, saysNothingOfPress } from '../../../lib/music/video/shared';
import { credits, shotName } from '../../../lib/music/video/text';
import type { VideoError as VideoErrorValue, VideoQuote } from '../../../lib/music/video/types';
import type { VideoPress } from '../../../lib/music/video/useVideoPress';
import { MoneyLine, VideoError, videoSheets } from './VideoParts';

interface Props {
    readonly quote: VideoQuote | null; readonly quoting: boolean; readonly quoteError: VideoErrorValue | null; readonly press: VideoPress;
    readonly onQuote: () => void; readonly onPress: () => void; readonly pressLabel: string; readonly canQuote: boolean; readonly boughtAs?: string | null;
}
/** The server's own lines and total, then the one press. It computes no amount. */
export function VideoReceipt({ quote, quoting, quoteError, press, onQuote, onPress, pressLabel, canQuote, boughtAs = null }: Props) {
    const s = useThemedStyles(videoSheets);
    const router = useRouter();
    useAnnouncement(quoting ? t('app.music.video.receipt.quoting') : quote ? `${t('app.music.video.receipt.ready')}: ${credits(quote.total_credits)}` : null, { everywhere: true });
    // The server decides when a price has expired: this phone's clock may be wrong.
    const stale = !press.busy && needsNewQuote(press.error);
    const { held } = press;
    const noQuote = quoting || held || press.busy;
    const heldWhy = held ? <Text tone="secondary">{t(press.unreadable ? 'musicVideo.unreadable' : press.pending.length ? 'app.music.video.pending.title' : 'app.music.video.pending.sending')}</Text> : null;
    const poor = !stale && !held && !press.busy && (!quote?.affordable || press.error?.code === 'insufficient_balance');
    const shown = held ? null : press.error?.code === 'not_found' ? { code: 'quote_expired' } : press.error;
    const again = t(quoting ? 'app.music.video.receipt.quoting' : 'app.music.video.receipt.again');
    if (boughtAs) return <View style={s.group}>
        <Text accessibilityLiveRegion="polite">{t('app.music.video.pending.bought')}</Text>
        <Button label={t('app.music.video.pending.open')} onPress={() => router.push({ pathname: '/music/videos/[id]', params: { id: boughtAs } })} />
    </View>;
    if (!quote) return <View style={s.group}>
        <Text tone="secondary">{t('app.music.video.receipt.before')}</Text>
        <VideoError error={held && quoteError && !saysNothingOfPress(quoteError) ? null : quoteError ?? shown} />
        {heldWhy}
        <Button testID="video-quote" disabled={!canQuote || noQuote} loading={quoting} label={t(quoting ? 'app.music.video.receipt.quoting' : 'app.music.video.receipt.review')} onPress={onQuote} />
    </View>;
    return <View style={s.group}>
        <Card testID="video-receipt">
            <Text variant="title3">{t('app.music.video.receipt.ready')}</Text>
            {quote.lines.map(line => <MoneyLine key={`${line.kind}${line.ordinal ?? ''}`} label={line.kind === 'join' ? t('app.music.video.join') : shotName(line.ordinal!)} amount={credits(line.credits)} />)}
            {(quote.reused ?? []).map(n => <MoneyLine key={`reused${n}`} label={shotName(n)} amount={t('app.music.video.receipt.reused')} />)}
            <MoneyLine strong label={t('app.music.video.receipt.total')} amount={credits(quote.total_credits)} />
            <Text variant="footnote" tone="secondary">{t('app.music.video.receipt.balance')} {credits(quote.balance)}</Text>
        </Card>
        <Text tone="secondary">{t('app.music.video.receipt.rules')}</Text>
        <VideoError error={poor && shown?.code === 'insufficient_balance' ? null : shown} />
        {heldWhy}
        {poor ? <Text tone="danger" accessibilityRole="alert">{t('app.music.video.err.insufficient_balance')}</Text> : null}
        {stale ? <Button disabled={noQuote} loading={quoting} label={again} onPress={onQuote} />
            : poor ? <Button label={t('app.music.video.receipt.buyCredits')} onPress={() => router.push('/credits')} />
                : <Button testID="video-press" disabled={press.busy || held} loading={press.busy} label={press.busy ? t('app.music.video.receipt.sending') : pressLabel} onPress={onPress} />}
        {poor ? <Button variant="secondary" disabled={noQuote} loading={quoting} label={again} onPress={onQuote} /> : null}
    </View>;
}

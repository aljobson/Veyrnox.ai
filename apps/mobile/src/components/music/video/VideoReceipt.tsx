import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Button, Card, Text, useThemedStyles } from '../../ui';
import { t } from '../../../lib/i18n';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { videoReceiptAction, type VideoReceiptInput } from '../../../lib/music/video/videoReceiptAction';
import { credits, shotName } from '../../../lib/music/video/text';
import { MoneyLine, VideoError, videoSheets } from './VideoParts';

/** The server's own lines and total, then the one press. It computes no amount. */
export function VideoReceipt({ quote, quoting, quoteError, press, onQuote, onPress, pressLabel, canQuote, boughtAs = null }: VideoReceiptInput) {
    const s = useThemedStyles(videoSheets);
    const router = useRouter();
    useAnnouncement(quoting ? t('app.music.video.receipt.quoting') : quote ? `${t('app.music.video.receipt.ready')}: ${credits(quote.total_credits)}` : null, { everywhere: true });
    const action = videoReceiptAction({ quote, quoting, quoteError, press, onQuote, onPress, pressLabel, canQuote, boughtAs }, {
        open: id => router.push({ pathname: '/music/videos/[id]', params: { id } }), credits: () => router.push('/credits'),
    });
    const { poor, error, again, noQuote } = action;
    const heldWhy = action.heldText ? <Text tone="secondary">{action.heldText}</Text> : null;
    const button = <Button testID={action.testID} disabled={action.disabled} loading={action.loading} label={action.label} onPress={action.onPress} />;
    if (boughtAs) return <View style={s.group}>
        <Text accessibilityLiveRegion="polite">{t('app.music.video.pending.bought')}</Text>
        {button}
    </View>;
    if (!quote) return <View style={s.group}>
        <Text tone="secondary">{t('app.music.video.receipt.before')}</Text>
        <VideoError error={error} />
        {heldWhy}
        {button}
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
        <VideoError error={error} />
        {heldWhy}
        {poor ? <Text tone="danger" accessibilityRole="alert">{t('app.music.video.err.insufficient_balance')}</Text> : null}
        {button}
        {poor ? <Button variant="secondary" disabled={noQuote} loading={quoting} label={again} onPress={onQuote} /> : null}
    </View>;
}

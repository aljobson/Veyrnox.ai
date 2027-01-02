import { Alert } from 'react-native';
import { rawText, t } from '../../lib/i18n';
import type { KeptOrder } from '../../lib/music/orderStore';
import { credits, dateText } from '../../lib/music/video/text';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { ds } from '../../theme';
import { Button, Card, Text } from '../ui';
import { MusicLyricsPanel } from './MusicLyricsPanel';
import { MusicNotice } from './MusicNotice';

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** A paid press nobody has seen the answer to. It offers the same press again, and a new order only after that found nothing out. */
export function MusicOrderNotice({ flow, order, words, lyrics, busy, error }: {
    flow: { confirm(): Promise<void>; startOver(): void }; order: KeptOrder;
    /** What was ordered, as far as this phone still knows: signing out removes the words and keeps the order. */
    words?: readonly unknown[]; lyrics?: unknown; busy: boolean; error: string | null;
}) {
    const lost = t('app.music.suno.order.lost', { when: dateText(order.at) });
    const unclear = order.repeated && !busy ? t('app.music.video.pending.unclear') : null;
    const checking = t('app.music.video.pending.checking'), startOver = t('app.music.suno.startOver');
    useAnnouncement(lost, { onMount: true, everywhere: true });
    useAnnouncement(busy ? checking : unclear, { everywhere: true });
    const confirmStartOver = () => Alert.alert(rawText(startOver), rawText(t('app.music.suno.order.startOverWarning')), [
        { text: t('acct.cancel'), style: 'cancel' },
        { text: startOver, style: 'destructive', onPress: flow.startOver },
    ]);
    return <Card testID="music-order" style={{ gap: ds.space.md }}>
        <Text variant="title3" accessibilityRole="header">{t('app.music.video.pending.title')}</Text>
        <Text>{lost}</Text>
        {[...new Set(words?.filter(isText))].map(text => <Text key={text} selectable tone="secondary">{text}</Text>)}
        {isText(lyrics) ? <MusicLyricsPanel value={lyrics} /> : null}
        {unclear ? <Text>{unclear}</Text> : null}
        {error ? <MusicNotice message={error} tone="error" /> : null}
        <Button label={busy ? checking : `${t('app.music.video.pending.retry')} · ${order.credits === 0 ? t('library.costFree') : credits(order.credits)}`}
            textStyle={{ textAlign: 'center' }} disabled={busy} onPress={() => void flow.confirm()} />
        {order.repeated ? <Button variant="secondary" label={startOver} disabled={busy} onPress={confirmStartOver} /> : null}
    </Card>;
}

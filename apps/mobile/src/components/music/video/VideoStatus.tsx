import { View } from 'react-native';
import { Text, useThemedStyles } from '../../ui';
import { rawText, t } from '../../../lib/i18n';
import { ledgerView } from '../../../lib/music/video/shared';
import { credits, dateText, phaseText, shotName } from '../../../lib/music/video/text';
import type { MusicVideo, VideoFacts } from '../../../lib/music/video/types';
import { MoneyLine, videoSheets } from './VideoParts';

export function VideoProgress({ d }: { d: VideoFacts }) {
    const s = useThemedStyles(videoSheets);
    const text = d.phase === 'shots' ? phaseText(d) : t(d.phase === 'waiting' ? 'app.music.video.progress.waiting' : 'app.music.video.progress.joining');
    const steps = d.total + 1;
    const share = (d.phase === 'joining' ? d.total + 0.5 : d.done) / steps;
    return <View style={s.group}>
        <Text variant="bodyStrong" accessibilityLiveRegion="polite">{text}</Text>
        <View accessible accessibilityRole="progressbar" accessibilityLabel={t('app.music.video.progress.label')} accessibilityValue={{ min: 0, max: steps, now: d.done, text: rawText(text) }} style={s.track}>
            <View style={[s.fill, { width: `${100 * share}%` }]} />
        </View>
        <Text tone="secondary">{t('musicVideo.leave')}</Text>
    </View>;
}

export function VideoLedger({ video, balance }: { video: MusicVideo; balance: number | null }) {
    const s = useThemedStyles(videoSheets);
    const ledger = ledgerView(video);
    return <View style={s.tight}>
        {ledger.charges.map((line, i) => <MoneyLine key={`${line.type}${line.kind}${line.ordinal}${i}`} ruled={i > 0}
            label={t('app.music.video.ledger.charge', { what: line.kind === 'join' ? t('app.music.video.join') : shotName(line.ordinal ?? 0) })}
            amount={credits(line.credits, '−')} sub={dateText(line.created_at)} />)}
        <MoneyLine strong label={t('app.music.video.ledger.charged')} amount={credits(video.charged_credits)} />
        {ledger.refunded !== null ? <>
            <MoneyLine strong label={t('app.music.video.ledger.refunded')} amount={credits(ledger.refunded)} />
            <Text variant="footnote" tone="secondary">{t('app.music.video.ledger.expiry')}</Text>
        </> : null}
        {balance !== null ? <Text variant="footnote" tone="secondary">{t('app.music.video.ledger.left')} {credits(balance)}</Text> : null}
    </View>;
}

/** What a Library card adds for a music video under way. */
export const libraryFacts = (video: MusicVideo, d: VideoFacts): string => [
    phaseText(d), `${t('app.music.video.ledger.charged')} ${credits(video.charged_credits)}`,
    video.refunded_credits > 0 ? `${t('app.music.video.ledger.refunded')} ${credits(video.refunded_credits)}` : null,
].filter(Boolean).join(' · ');

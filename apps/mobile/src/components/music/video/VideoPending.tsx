import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Button, Card, Text, useThemedStyles } from '../../ui';
import { t } from '../../../lib/i18n';
import { saysNothingOfPress } from '../../../lib/music/video/shared';
import { dateText } from '../../../lib/music/video/text';
import type { PressNotice, VideoPress } from '../../../lib/music/video/useVideoPress';
import { VideoError, videoSheets } from './VideoParts';

const noticeText = (notice: PressNotice) => t(notice.kind === 'gone' ? 'musicVideo.settledElsewhere' : `app.music.video.pending.${notice.kind}`);

/** A press we could not confirm. It offers a look-up and the same press again, and nothing that could buy a second video. */
export function VideoPending({ press }: { press: VideoPress }) {
    const s = useThemedStyles(videoSheets);
    const router = useRouter();
    // The one being repeated stays in view while it is sent.
    const saved = press.acting?.press ?? press.pending[0];
    if (!saved) {
        if (press.unreadable) return <Card testID="video-unreadable"><Text accessibilityRole="alert">{t('musicVideo.unreadable')}</Text></Card>;
        const { notice } = press;
        if (notice) return <Card testID="video-notice" style={s.group}>
            <Text accessibilityLiveRegion="polite">{noticeText(notice)}</Text>
            {notice.requestId ? <Button variant="secondary" label={t('app.music.video.pending.open')} onPress={() => router.push({ pathname: '/music/videos/[id]', params: { id: notice.requestId! } })} /> : null}
        </Card>;
        if (!press.sending.length || press.busy) return null;
        return <Card testID="video-sending"><Text accessibilityLiveRegion="polite">{t('app.music.video.pending.sending')}</Text></Card>;
    }
    // "Nothing was charged" and the like may be untrue of the lost press, so only neutral answers are shown as they are.
    const unclear = Boolean(press.error && !saysNothingOfPress(press.error));
    const status = press.busy ? t('app.music.video.pending.checking') : press.missing ? t('app.music.video.pending.missing')
        : unclear ? t('app.music.video.pending.unclear') : press.notice ? noticeText(press.notice) : null;
    return <Card testID="video-pending" style={s.group}>
        <Text variant="title3">{t('app.music.video.pending.title')}</Text>
        <Text>{t('app.music.video.pending.help', { when: dateText(saved.at) })}</Text>
        {status ? <Text accessibilityLiveRegion="polite">{status}</Text> : null}
        <VideoError error={unclear ? null : press.error} />
        <View style={s.group}>
            <Button variant={press.missing ? 'secondary' : 'primary'} disabled={press.busy} label={t('app.music.video.pending.check')} onPress={() => void press.check(saved)} />
            <Button variant={press.missing ? 'primary' : 'secondary'} disabled={press.busy} label={t('app.music.video.pending.retry')} onPress={() => void press.retry(saved)} />
        </View>
    </Card>;
}

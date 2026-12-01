import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Button, Text, useThemedStyles } from '../../ui';
import { rawText, t } from '../../../lib/i18n';
import { asVideoError, cancelVideo } from '../../../lib/music/video/client';
import { describeVideo } from '../../../lib/music/video/shared';
import { number } from '../../../lib/music/video/text';
import type { MusicVideo, VideoError as VideoErrorValue } from '../../../lib/music/video/types';
import { refreshBalance, type VideoAccount } from '../../../lib/music/video/useVideoAccount';
import { VideoError, videoSheets } from './VideoParts';

/** Cancelling is safe to repeat: the server refunds each unsent part once. */
export function VideoCancel({ who, video, onDone }: { who: VideoAccount; video: MusicVideo; onDone: () => Promise<void> }) {
    const s = useThemedStyles(videoSheets);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<VideoErrorValue | null>(null);
    const [left, setLeft] = useState<number | null>(null);
    const cancel = async () => {
        setBusy(true); setError(null);
        try {
            const answer = await cancelVideo(who.gateway, video.id);
            setLeft(Number(answer?.still_running) || 0);
            refreshBalance(who.api, who.account);
        } catch (reason) { setError(asVideoError(reason)); }
        finally { setBusy(false); await onDone(); }
    };
    // The answer counts the shots of that moment; once the video was read again its own shots are counted.
    const running = video.status === 'cancelled' ? describeVideo(video).runningShots.length : left ?? 0;
    if (left !== null) return <Text accessibilityLiveRegion="polite">{running > 0 ? t('app.music.video.cancel.doneRunning', { count: number(running) }) : t('app.music.video.cancel.done')}</Text>;
    if (!video.can_cancel && !error) return null;
    return <View style={s.group}>
        <VideoError error={error} />
        {video.can_cancel ? <Button testID="video-cancel" variant="secondary" disabled={busy} loading={busy} label={t(busy ? 'app.music.video.cancel.busy' : 'app.music.video.cancel.open')}
            onPress={() => Alert.alert(rawText(t('app.music.video.cancel.title')), rawText(t('app.music.video.cancel.help')), [
                { text: rawText(t('app.music.video.cancel.keep')), style: 'cancel' },
                { text: rawText(t('app.music.video.cancel.confirm')), style: 'destructive', onPress: () => void cancel() },
            ])} /> : null}
    </View>;
}

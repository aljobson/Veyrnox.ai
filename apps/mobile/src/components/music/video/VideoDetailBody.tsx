import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Text, useThemedStyles } from '../../ui';
import { LoadingSkeleton } from '../../LoadingSkeleton';
import { t } from '../../../lib/i18n';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { useBalance } from '../../../lib/useBalance';
import { describeVideo, redoOneShot } from '../../../lib/music/video/shared';
import { dateText, number, outcomeLines, shapeName, shotName } from '../../../lib/music/video/text';
import type { VideoShot } from '../../../lib/music/video/types';
import { useMusicVideo } from '../../../lib/music/video/useMusicVideo';
import type { VideoAccount } from '../../../lib/music/video/useVideoAccount';
import { useVideoPress } from '../../../lib/music/video/useVideoPress';
import { VideoCancel } from './VideoCancel';
import { VideoClip } from './VideoClip';
import { VideoPending } from './VideoPending';
import { VideoRedo, type RedoPick } from './VideoRedo';
import { VideoLedger, VideoProgress } from './VideoStatus';
import { VideoError, videoSheets } from './VideoParts';

const shotState = (shot: VideoShot) => (shot.state === 'failed'
    ? (shot.refunded ? (shot.error_code === 'user_cancelled' ? 'cancelled' : 'refunded') : shot.reused ? 'failed' : 'refundPending')
    : shot.reused ? 'reused' : shot.state);

function Shot({ who, shot, canDelete, onDeleted, onRedo }: { who: VideoAccount; shot: VideoShot; canDelete: boolean; onDeleted: () => void; onRedo?: (ordinal: number) => void }) {
    const s = useThemedStyles(videoSheets);
    const name = shotName(shot.ordinal);
    return <Card style={s.group}>
        <View style={s.line}>
            <Text variant="bodyStrong" accessibilityRole="header">{name}</Text>
            <Text tone={shot.state === 'failed' ? 'danger' : 'secondary'}>{t(`app.music.video.shotState.${shotState(shot)}`)}</Text>
        </View>
        {shot.state === 'failed' && shot.error_code === 'provider_moderation' ? <Text tone="secondary">{t('app.music.video.shotState.moderation')}</Text> : null}
        {shot.state === 'succeeded' ? <VideoClip who={who} jobId={shot.job_id} label={name} canDelete={canDelete && !shot.reused} onDeleted={onDeleted} /> : null}
        {onRedo ? <Button testID={`redo-shot-${shot.ordinal}`} variant="secondary" label={t('app.music.video.canvas.redo')} accessibilityHint={name} onPress={() => onRedo(shot.ordinal)} /> : null}
    </Card>;
}

/** `enabled`: a video can be bought now. The rest of the screen works without it, because paid work stays reachable. */
export function VideoDetailBody({ who, id, enabled }: { who: VideoAccount; id: string; enabled: boolean }) {
    const s = useThemedStyles(videoSheets);
    const router = useRouter();
    const balance = useBalance();
    const { video, error, reload } = useMusicVideo(who, id);
    const [pick, setPick] = useState<RedoPick | null>(null);
    const open = (next: string) => router.push({ pathname: '/music/videos/[id]', params: { id: next } });
    const press = useVideoPress(who, next => {
        if (next === id) { void reload(); return true; }
        open(next);
        return true;
    });
    const d = video ? describeVideo(video) : null;
    const working = d ? ['shots', 'waiting', 'joining'].includes(d.phase) : false;
    // The end is said: the progress line that spoke until now is gone by then.
    useAnnouncement(d && !working ? t(`app.music.video.phase.${d.phase}`) : null, { everywhere: true });
    if (!video || !d) return error ? <VideoError error={error} onRetry={() => void reload()} /> : <LoadingSkeleton label={t('app.music.video.loading')} variant="dashboard" />;
    const lines = outcomeLines(d);
    const deleted = () => void reload();
    const redoable = enabled && video.can_redo === true;
    const redoShot = (n: number) => { const chosen = redoOneShot(video, n); if (chosen) setPick({ chosen, at: Date.now() }); };
    return <View style={s.content}>
        <View style={s.tight}>
            <Text variant="title2">{video.song_title ?? t('app.music.video.title')}</Text>
            <Text variant="footnote" tone="secondary">{t('app.music.video.detail.facts', { seconds: number(video.length_seconds), shape: shapeName(video.aspect), when: dateText(video.created_at) })}</Text>
        </View>
        {video.redo_of ? <Button variant="tertiary" tone="accent" label={t('app.music.video.detail.redoOf')} onPress={() => open(video.redo_of!)} /> : null}
        <VideoError error={error} onRetry={() => void reload()} />
        <VideoPending press={press} />
        <Card testID="video-state" style={s.group}>
            <Text variant="title3">{t(`app.music.video.phase.${d.phase}`)}</Text>
            {working ? <VideoProgress d={d} /> : null}
            {lines.map(line => <Text key={line} accessibilityLiveRegion="polite">{line}</Text>)}
            <VideoCancel who={who} video={video} onDone={reload} />
            {d.phase === 'stored' ? <VideoClip who={who} jobId={video.join.job_id} label={t('app.music.video.detail.player')} canDelete onDeleted={deleted} /> : null}
        </Card>
        <Card style={s.tight}>
            <Text variant="title3">{t('app.music.video.detail.receipt')}</Text>
            <VideoLedger video={video} balance={balance} />
        </Card>
        <Text variant="title3" accessibilityRole="header">{t('app.music.video.detail.shots')}</Text>
        {redoable ? <Text tone="secondary">{t('app.music.video.canvas.help')}</Text> : null}
        {video.shots.map(shot => <Shot key={shot.ordinal} who={who} shot={shot} canDelete={!d.live} onDeleted={deleted} onRedo={redoable ? redoShot : undefined} />)}
        {redoable ? <Card testID="video-redo" style={s.group}>
            <Text variant="title3">{t(d.phase === 'stored' ? 'app.music.video.redo.titleStored' : 'app.music.video.redo.title')}</Text>
            <VideoRedo key={video.id} who={who} video={video} press={press} pick={pick} />
        </Card> : null}
        <Button variant="secondary" label={t('app.music.video.back')} onPress={() => router.push('/music/videos' as never)} />
        <Button variant="secondary" label={t('app.music.video.detail.library')} onPress={() => router.push('/library')} />
    </View>;
}

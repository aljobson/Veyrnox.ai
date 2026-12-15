import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button, Card, Text, useThemedStyles } from '../../ui';
import { EmptyState } from '../../EmptyState';
import { LoadingSkeleton } from '../../LoadingSkeleton';
import { rawText, t } from '../../../lib/i18n';
import { asVideoError, readVideo, readVideos } from '../../../lib/music/video/client';
import { describeVideo, refreshOlder } from '../../../lib/music/video/shared';
import { dateText, number, phaseText, shapeName } from '../../../lib/music/video/text';
import type { MusicVideo, VideoError as VideoErrorValue } from '../../../lib/music/video/types';
import type { VideoAccount } from '../../../lib/music/video/useVideoAccount';
import { useVideoPress } from '../../../lib/music/video/useVideoPress';
import { JobThumb, useAssetLinks, type AssetLinks } from '../../JobThumb';
import { VideoPending } from './VideoPending';
import { VideoError, videoSheets } from './VideoParts';

const PAGE = 10, REFRESH_MS = 10_000;
interface State { readonly videos: readonly MusicVideo[]; readonly next: string | null; readonly loading: boolean; readonly more: boolean; readonly ready: boolean; readonly error: VideoErrorValue | null; readonly failedBefore: string | null }
const START: State = { videos: [], next: null, loading: true, more: false, ready: false, error: null, failedBefore: null };

export function previewJobIdForVideo(video: MusicVideo): string | null {
    if (video.join?.state === 'succeeded' && video.join.job_id) return video.join.job_id;
    return video.shots.find(shot => shot.state === 'succeeded' && shot.job_id)?.job_id ?? null;
}

function Row({ video, links }: { video: MusicVideo; links: AssetLinks }) {
    const s = useThemedStyles(videoSheets);
    const router = useRouter();
    const d = describeVideo(video);
    const title = video.song_title || dateText(video.created_at), state = phaseText(d);
    const facts = `${video.song_title ? `${dateText(video.created_at)} · ` : ''}${t('app.music.video.home.facts', { seconds: number(video.length_seconds), shape: shapeName(video.aspect) })}`;
    const previewJobId = previewJobIdForVideo(video);
    return <Card accessibilityRole="button" accessibilityLabel={rawText(`${title}, ${state}, ${facts}`)} onPress={() => router.push({ pathname: '/music/videos/[id]', params: { id: video.id } })}>
        <View style={s.mediaRow}>
            {previewJobId ? <View testID="music-video-thumb"><JobThumb links={links} jobId={previewJobId} size={64} /></View> : null}
            <View style={s.mediaCopy}>
                <View style={s.line}><Text variant="bodyStrong" style={s.grow}>{title}</Text><Text tone={d.phase === 'failed' ? 'danger' : 'secondary'}>{state}</Text></View>
                <Text variant="footnote" tone="secondary">{facts}</Text>
            </View>
        </View>
    </Card>;
}

/** `enabled`: a video can be made now. The list itself is always there, because paid work stays reachable. */
export function VideoList({ who, enabled, off }: { who: VideoAccount; enabled: boolean; off: boolean }) {
    const s = useThemedStyles(videoSheets);
    const router = useRouter();
    const { gateway, api } = who;
    const links = useAssetLinks(api);
    const [state, setState] = useState<State>(START);
    const shown = useRef<readonly MusicVideo[]>([]);
    const ticket = useRef(0);
    useEffect(() => { shown.current = state.videos; }, [state.videos]);
    const press = useVideoPress(who, id => { router.push({ pathname: '/music/videos/[id]', params: { id } }); return true; });
    const load = useCallback(async (before: string | null = null) => {
        const mine = (ticket.current += 1);
        setState(old => ({ ...old, loading: !before, more: Boolean(before), error: null }));
        try {
            const page = await readVideos(gateway, PAGE, before);
            const fresh = before || shown.current.length <= PAGE ? [] : await refreshOlder(shown.current, page.videos, id => readVideo(gateway, id));
            if (ticket.current !== mine) return;
            const newer = new Map(fresh.map(v => [v.id, v]));
            setState(old => {
                const done = { loading: false, more: false, ready: true, error: null, failedBefore: null };
                if (before) return { ...done, videos: [...old.videos, ...page.videos.filter(v => !old.videos.some(x => x.id === v.id))], next: page.next_before };
                // A refresh replaces the first page and keeps the older ones already shown.
                const known = new Set(page.videos.map(v => v.id));
                const older = old.videos.length > PAGE ? old.videos.filter(v => !known.has(v.id)).map(v => newer.get(v.id) ?? v) : [];
                return { ...done, videos: [...page.videos, ...older], next: older.length ? old.next : page.next_before };
            });
        } catch (reason) {
            if (ticket.current === mine) setState(old => ({ ...old, loading: false, more: false, error: asVideoError(reason), failedBefore: before }));
        }
    }, [gateway]);
    const [focused, setFocused] = useState(false);
    useFocusEffect(useCallback(() => { setFocused(true); void load(); return () => { setFocused(false); ticket.current += 1; }; }, [load]));
    const live = focused && !state.loading && !state.more && !state.error && state.videos.some(v => describeVideo(v).live);
    useEffect(() => {
        if (!live) return;
        const tick = () => { if (AppState.currentState !== 'background') void load(); };
        const timer = setTimeout(tick, REFRESH_MS);
        const sub = AppState.addEventListener('change', value => { if (value === 'active') tick(); });
        return () => { clearTimeout(timer); sub.remove(); };
    }, [live, load, state]);
    const empty = state.ready && !state.error && !state.videos.length;
    const make = () => router.push('/music/videos/new' as never);
    return <View style={s.content}>
        <VideoPending press={press} />
        {off ? <Text tone="secondary">{t('musicVideo.off')}</Text> : null}
        {enabled && !empty ? <Button testID="video-new" label={t('music.video.home.create')} onPress={make} /> : null}
        <VideoError error={state.error} onRetry={() => void load(state.failedBefore)} />
        {!state.ready && state.loading ? <LoadingSkeleton label={t('app.music.video.loading')} variant="list" rows={3} /> : null}
        {empty ? <>
            <EmptyState title={t('app.music.video.home.emptyTitle')} body={off ? undefined : t('app.music.video.home.emptyHelp')} />
            {enabled ? <Button testID="video-new" label={t('music.video.home.create')} onPress={make} /> : null}
        </> : null}
        {state.videos.map(video => <Row key={video.id} video={video} links={links} />)}
        {state.next ? <Button variant="secondary" disabled={state.more} loading={state.more} label={t('app.music.video.home.older')} onPress={() => void load(state.next)} /> : null}
    </View>;
}

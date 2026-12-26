import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
import { Text, Icon, themedStyles, useThemedStyles } from '../ui';
import { SongCover, VideoCover } from './MediaTape';
import { LibraryVideoPreview } from './LibraryVideoPreview';
import { useReducedMotion } from '../ui/useReducedMotion';
import { usePreviewsPaused } from '../../lib/previewMotion';
import { GeneratedChip } from './GeneratedChip';
import { LoadingState } from '../LoadingState';
import { rowStatus, shownFile } from '../../lib/libraryView';
import type { AssetLink } from '../../lib/libraryMedia';
import type { Job, Kind } from '../../lib/media';
import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
export interface LibraryMediaProps {
    job: Job; kind?: Kind; link?: AssetLink; poster?: VideoThumbnail | null;
    coverUri?: string | null;
    title?: string;
    audio?: { playing: boolean; toggle(): void };
    /** A thumbnail too small for the label: the row prints it beside the title instead. */
    labelOutside?: boolean;
    /** The card clips the picture, so it has no corners of its own. */
    flush?: boolean;
    /** On screen now: a video plays silently. */
    moving?: boolean;
}

// Changing startTime resets first-frame visibility. Only use a poster already available when playback starts.
function VisibleVideo({ url, posterTime }: { url: string; posterTime?: number }) {
    const [startTime] = useState(posterTime);
    return <LibraryVideoPreview url={url} startTime={startTime} />;
}

export function LibraryMedia({ job, kind, link, poster, coverUri, title, audio, labelOutside = false, flush = false, moving = false }: LibraryMediaProps) {
    const styles = useThemedStyles(sheets);
    const still = useReducedMotion();
    const paused = usePreviewsPaused();
    const [failedPoster, setFailedPoster] = useState<VideoThumbnail | null>(null);
    const showPoster = !!poster && failedPoster !== poster;
    const posterStart = showPoster && typeof poster.actualTime === 'number' && poster.actualTime > 0.5 ? poster.actualTime : undefined;
    const status = rowStatus(job);
    const held = status === 'held' || link?.kind === 'held';
    const file = shownFile(job, link);
    return <View style={[styles.frame, flush && styles.flush]}>
        {held ? <><Text variant="caption" tone="secondary">{t('library.status.held')}</Text><Text variant="caption" tone="tertiary">{t('libraryCreate.heldBody')}</Text></>
            : status === 'creating' ? <LoadingState label={t('library.status.creating')} size="small" />
            : file?.mime.startsWith('image/') ? <Image source={{ uri: file.url }} cachePolicy="memory" contentFit="cover" style={styles.fill} accessibilityLabel={t('job.title')} />
            : file?.mime.startsWith('video/') ? <>
                {showPoster ? <Image source={poster} cachePolicy="memory" contentFit="cover" style={styles.fill} onError={() => setFailedPoster(poster ?? null)} /> : <VideoCover />}
                {moving && !still && !paused ? <VisibleVideo key={job.job_id} url={file.url} posterTime={posterStart} /> : null}
                <View style={styles.play}><Icon name="video" size={16} /></View>
            </>
            : status === 'ready' && (file?.mime.startsWith('audio/') || kind === 'audio') ? <><SongCover uri={coverUri} seed={job.job_id} title={title ?? job.label} />
                {file && audio ? <Pressable accessibilityRole="button" accessibilityLabel={rawText(t(audio.playing ? 'cinemaUpload.pause' : 'cinemaBrowse.play'))} style={styles.control}
                    onPress={event => { event.stopPropagation(); audio.toggle(); }}><View style={styles.dot}><Icon name={audio.playing ? 'pauseCircle' : 'play'} size={16} tint={styles.dotInk.color} /></View></Pressable> : null}</>
            : status === 'ready' && kind === 'video' ? <VideoCover />
            : <Icon name={kind ?? 'image'} tint={status === 'failed' || status === 'refunded' ? styles.danger.color : styles.dim.color} />}
        {file && !labelOutside ? <GeneratedChip /> : null}
    </View>;
}
const sheets = themedStyles(p => ({
    frame: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.bgElevated2, overflow: 'hidden', borderRadius: 8 },
    flush: { borderRadius: 0 },
    fill: { width: '100%', height: '100%' },
    control: { position: 'absolute', bottom: 0, end: 0, width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'flex-end', padding: 4 },
    dot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: p.accent }, dotInk: { color: p.onAccent },
    play: { position: 'absolute', bottom: 4, end: 4, padding: 6, borderRadius: 20, backgroundColor: p.bgElevated1 },
    danger: { color: p.danger }, dim: { color: p.textTertiary },
}));

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Button, Card, Chip, ListRow, Text, TextField, useThemedStyles } from '../../ui';
import { LoadingSkeleton } from '../../LoadingSkeleton';
import { MusicPlayer } from '../MusicPlayer';
import { rawText, t } from '../../../lib/i18n';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { listSongs } from '../../../lib/music/client';
import { MUSIC_ASSET_PATH } from '../../../lib/music/validate';
import { toVideoError } from '../../../lib/music/video/client';
import type { DraftSong } from '../../../lib/music/video/drafts';
import { MIN_SECONDS, partBounds, songSinger, type Part } from '../../../lib/music/video/shared';
import { number, timeText } from '../../../lib/music/video/text';
import type { VideoError as VideoErrorValue } from '../../../lib/music/video/types';
import type { VideoAccount } from '../../../lib/music/video/useVideoAccount';
import type { MusicSongRow } from '../../../lib/music/types';
import { PartSlider } from './PartSlider';
import { VideoError, videoSheets } from './VideoParts';

const SEARCH_PAUSE_MS = 350;
/** A song the video can be asked for: it has a version and a file the phone can play. */
export function asDraftSong(song: Pick<MusicSongRow, 'id' | 'title' | 'version_id' | 'audio_url' | 'about'>): DraftSong | null {
    const jobId = MUSIC_ASSET_PATH.exec(song.audio_url ?? '')?.[1];
    return song.version_id && jobId ? { versionId: song.version_id, songId: song.id, jobId, title: song.title, singer: songSinger(song.about) } : null;
}

type InitialSongList = { songs: readonly MusicSongRow[]; error: VideoErrorValue | null } | null;
function SongPicker({ who, picking, onPick, initialSongList }: { initialSongList?: InitialSongList; who: VideoAccount; picking: string | null; onPick: (song: DraftSong) => void }) {
    const s = useThemedStyles(videoSheets);
    const router = useRouter();
    const [query, setQuery] = useState('');
    const [state, setState] = useState<{ songs: readonly DraftSong[]; loading: boolean; query: string; error: VideoErrorValue | null }>({ songs: [], loading: true, query: '', error: null });
    const [attempt, setAttempt] = useState(0);
    const asked = useRef(0);
    const initialListUsed = useRef(false);
    useEffect(() => {
        const text = query.trim(), mine = (asked.current += 1);
        if (!text && !initialListUsed.current && initialSongList !== undefined && attempt === 0) {
            if (initialSongList) { initialListUsed.current = true; setState({ songs: initialSongList.songs.map(asDraftSong).filter((song): song is DraftSong => song !== null), loading: false, query: '', error: initialSongList.error }); }
            return;
        }
        initialListUsed.current = true;
        const timer = setTimeout(() => {
            setState(current => ({ ...current, loading: true, error: null }));
            listSongs(who.api, { limit: 50, ...(text ? { q: text } : {}) }).then(rows => {
                if (asked.current === mine) setState({ songs: rows.map(asDraftSong).filter((song): song is DraftSong => song !== null), loading: false, query: text, error: null });
            }, reason => { if (asked.current === mine) setState({ songs: [], loading: false, query: text, error: toVideoError(reason) }); });
        }, text ? SEARCH_PAUSE_MS : 0);
        return () => { clearTimeout(timer); asked.current += 1; };
    }, [who.api, query, attempt, initialSongList]);
    const empty = !state.loading && !state.error && state.songs.length === 0;
    useAnnouncement(state.loading ? t('app.music.video.song.loading') : empty && state.query ? t('app.music.video.song.noMatch', { query: state.query }) : null, { everywhere: true });
    return <View style={s.group}>
        <TextField testID="video-song-search" label={t('app.music.video.song.search')} value={query} onChangeText={setQuery} maxLength={100} returnKeyType="search" autoCorrect={false} />
        <VideoError error={state.error} onRetry={() => setAttempt(n => n + 1)} />
        {state.loading && !state.songs.length ? <LoadingSkeleton label={t('app.music.video.song.loading')} variant="list" rows={3} /> : null}
        {empty ? <View style={s.group}>
            <Text>{state.query ? t('app.music.video.song.noMatch', { query: state.query }) : t('app.music.video.song.none')}</Text>
            {state.query ? <Text variant="footnote" tone="secondary">{t('app.music.video.song.noMatchHelp')}</Text> : null}
            {state.query ? <Button variant="secondary" label={t('app.music.video.song.clear')} onPress={() => setQuery('')} /> : null}
            <Button variant={state.query ? 'secondary' : 'primary'} label={t('app.music.video.song.create')} onPress={() => router.push('/music/create' as never)} />
        </View> : null}
        <View accessibilityLabel={t('app.music.video.song.list')}>
            {state.songs.map(song => {
                const action = t(picking === song.versionId ? 'app.music.video.song.checking' : 'app.music.video.song.use');
                return <ListRow key={song.songId} title={song.title} subtitle={action} accessibilityLabel={rawText(`${song.title}, ${action}`)} onPress={() => { if (!picking) onPick(song); }} />;
            })}
        </View>
    </View>;
}

/** `fileUri` plays a file that is still on the phone; `shape={false}` leaves out the picture shape. */
export function PartPicker({ song, durationMs, part, onPart, fileUri, shape = true }: { fileUri?: string; shape?: boolean; song: DraftSong; durationMs: number; part: Part; onPart: (patch: Partial<Part>) => void }) {
    const s = useThemedStyles(videoSheets);
    const bounds = partBounds(durationMs, part.startMs, part.lengthSeconds)!;
    const end = part.startMs + part.lengthSeconds * 1000;
    const seconds = t('app.music.video.part.seconds', { count: number(part.lengthSeconds) });
    const input = useMemo(() => ({ songId: song.songId, jobId: song.jobId, start: part.startMs / 1000, end: end / 1000,
        ...(fileUri ? { fileUri } : song.own ? { ownSourceId: song.versionId } : {}) }), [song.songId, song.jobId, song.own, song.versionId, fileUri, part.startMs, end]);
    return <View style={s.group}>
        <PartSlider testID="video-start" label={t('app.music.video.part.start')} valueText={timeText(part.startMs)} value={part.startMs} min={0} max={Math.floor(bounds.maxStartMs / 100) * 100} step={100}
            disabled={bounds.maxStartMs < 100} onChange={startMs => onPart({ startMs })} />
        <PartSlider testID="video-length" label={t('app.music.video.part.length')} valueText={seconds} value={part.lengthSeconds} min={MIN_SECONDS} max={bounds.maxLength} step={1}
            disabled={bounds.maxLength === MIN_SECONDS} onChange={lengthSeconds => onPart({ lengthSeconds })} />
        <Text tone="secondary">{t('app.music.video.part.range', { from: timeText(part.startMs), to: timeText(end) })}</Text>
        {/* Another part is another player: what was playing must not go on beside the part that is bought. */}
        <MusicPlayer key={`${fileUri ?? (song.jobId || song.versionId)}:${part.startMs}:${end}`} input={input} name={t('app.music.video.part.play')} />
        {shape ? <><Text variant="bodyStrong">{t('app.music.video.part.shape')}</Text>
        <View style={s.row} accessibilityRole="radiogroup" accessibilityLabel={t('app.music.video.part.shape')}>
            {(['9:16', '16:9'] as const).map(aspect => <Chip key={aspect} accessibilityRole="radio" accessibilityState={{ checked: part.aspect === aspect }} selected={part.aspect === aspect}
                label={t(aspect === '9:16' ? 'app.music.video.part.portrait' : 'app.music.video.part.landscape')} onPress={() => onPart({ aspect })} />)}
        </View></> : null}
    </View>;
}

interface Props {
    readonly initialSongList?: InitialSongList;
    readonly who: VideoAccount; readonly song: (DraftSong & { durationMs: number }) | null; readonly part: Part; readonly picking: string | null;
    readonly error: VideoErrorValue | null; readonly onRetry?: () => void; readonly onPick: (song: DraftSong) => void; readonly onChange: () => void; readonly onPart: (patch: Partial<Part>) => void;
}
export function VideoSongStep({ who, song, part, picking, error, onRetry, onPick, onChange, onPart, initialSongList }: Props) {
    const s = useThemedStyles(videoSheets);
    return <View style={s.group}>
        <VideoError error={error} onRetry={onRetry} />
        {!song ? <SongPicker who={who} picking={picking} onPick={onPick} initialSongList={initialSongList} /> : <>
            <Card style={s.group}>
                <Text variant="bodyStrong">{song.title}</Text>
                <Button variant="secondary" label={t('app.music.video.song.change')} onPress={onChange} />
            </Card>
            <PartPicker song={song} durationMs={song.durationMs} part={part} onPart={onPart} />
        </>}
    </View>;
}

import { randomUUID } from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Checkbox, Text, themedStyles, useThemedStyles } from '../../ui';
import { ApiError, type ApiClient } from '../../../lib/api';
import { discardCacheCopy } from '../../../lib/cacheFiles';
import { t } from '../../../lib/i18n';
import { listMusicSources, removeMusicSource, uploadMusicSource, type MusicOwnedSource } from '../../../lib/music';
import type { DraftSong } from '../../../lib/music/video/drafts';
import {
    beforeDecodeProblem, decodeOwnAudio, ownAudioDurationProblem, ownAudioErrorKey, ownAudioFileProblem, ownAudioSong, ownAudioTitle, probeOwnAudio, writeOwnAudioPart, type DecodedAudio,
} from '../../../lib/music/video/ownAudio';
import { MAX_SECONDS, partBounds, type Part } from '../../../lib/music/video/shared';
import { timeText } from '../../../lib/music/video/text';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { ds } from '../../../theme';
import { PartPicker } from './VideoSongStep';

interface Picked { readonly uri: string; readonly name: string; readonly audio: DecodedAudio; readonly durationMs: number }
const say = (key: string) => t(key as Parameters<typeof t>[0]);
const problemText = (problem: string) => say(problem === 'tooShort' ? 'app.music.video.err.song_too_short' : `app.music.video.own.err.${problem}`);
const refusal = (error: unknown) => say(ownAudioErrorKey(error instanceof ApiError ? error.code : undefined));

/** The person's own audio: choose a file, choose the part, confirm the rights, use it. Shown only while the server takes uploads (ADR-0397). */
export function VideoOwnAudio({ api, chosenId, disabled, onUse, onRemoved }: {
    api: ApiClient; chosenId: string | null; disabled: boolean; onUse: (song: DraftSong) => Promise<unknown>; onRemoved: () => void;
}) {
    const s = useThemedStyles(sheets);
    const [open, setOpen] = useState(false);
    const [sources, setSources] = useState<readonly MusicOwnedSource[]>([]);
    const [picked, setPicked] = useState<Picked | null>(null);
    const [part, setPart] = useState<Part>({ startMs: 0, lengthSeconds: MAX_SECONDS, aspect: '9:16', resolution: '720p' });
    const [rights, setRights] = useState(false);
    const [busy, setBusy] = useState<'reading' | 'uploading' | 'removing' | null>(null);
    const [message, setMessage] = useState('');
    const live = useRef(true);
    const cached = useRef<string | null>(null);
    const controller = useRef<AbortController | null>(null);
    const attempt = useRef<{ form: string; key: string } | null>(null);
    const status = busy === 'reading' ? t('app.music.video.own.reading') : busy === 'uploading' ? t('app.music.video.own.uploading') : null;
    useAnnouncement(status, { everywhere: true });

    useEffect(() => {
        live.current = true;
        void probeOwnAudio(api).then(async on => {
            if (!on || !live.current) return;
            setOpen(true);
            const kept = await listMusicSources(api).catch(() => []);
            if (live.current) setSources(kept.filter(source => source.status === 'ready'));
        });
        return () => { live.current = false; controller.current?.abort(); discardCacheCopy(cached.current); };
    }, [api]);

    const drop = () => { discardCacheCopy(cached.current); cached.current = null; setPicked(null); setRights(false); attempt.current = null; };
    async function choose() {
        setMessage('');
        let uri: string | null = null;
        try {
            const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
            if (result.canceled) return;
            const file = result.assets[0];
            uri = file.uri;
            if (!live.current) { discardCacheCopy(uri); return; }
            drop();
            cached.current = uri;
            const refused = ownAudioFileProblem({ name: file.name, type: file.mimeType, size: file.size });
            if (refused) { drop(); setMessage(problemText(refused)); return; }
            setBusy('reading');
            const early = await beforeDecodeProblem(uri, file.size);
            if (!live.current) return;
            if (early) { drop(); setMessage(problemText(early)); return; }
            const audio = await decodeOwnAudio(uri);
            if (!live.current) return;
            const problem = ownAudioDurationProblem(audio.duration);
            if (problem) { drop(); setMessage(problemText(problem)); return; }
            const durationMs = Math.floor(audio.duration * 1000);
            const bounds = partBounds(durationMs, 0, MAX_SECONDS)!;
            setPart(was => ({ ...was, startMs: bounds.startMs, lengthSeconds: bounds.lengthSeconds }));
            setPicked({ uri, name: file.name, audio, durationMs });
        } catch { if (live.current) { drop(); setMessage(problemText('unreadable')); } else discardCacheCopy(uri); }
        finally { if (live.current) setBusy(null); }
    }
    const movePart = (patch: Partial<Part>) => {
        const next = { ...part, ...patch };
        const bounds = picked && partBounds(picked.durationMs, next.startMs, next.lengthSeconds);
        if (bounds) setPart({ ...next, startMs: bounds.startMs, lengthSeconds: bounds.lengthSeconds });
    };
    async function use() {
        if (!picked || !rights || busy) return;
        const form = `${part.startMs}:${part.lengthSeconds}`;
        if (attempt.current?.form !== form) attempt.current = { form, key: `mvaudio.${randomUUID()}` };
        const { key } = attempt.current;
        const abort = new AbortController();
        controller.current = abort;
        setBusy('uploading'); setMessage('');
        let cut: string | null = null;
        try {
            const file = writeOwnAudioPart(picked.audio, part.startMs, part.lengthSeconds, picked.name, key);
            cut = file.uri;
            const source = await uploadMusicSource(api, file, key, () => undefined, abort.signal);
            if (!live.current) return;
            setSources(current => [source, ...current.filter(item => item.id !== source.id)]);
            drop();
            await onUse(ownAudioSong(source));
        } catch (error) { if (live.current) setMessage(refusal(error)); }
        finally { discardCacheCopy(cut); if (live.current) setBusy(null); }
    }
    async function remove(source: MusicOwnedSource) {
        setBusy('removing'); setMessage('');
        try {
            await removeMusicSource(api, source.id);
            if (!live.current) return;
            setSources(current => current.filter(item => item.id !== source.id));
            if (chosenId === source.id) onRemoved();
        } catch (error) { if (live.current) setMessage(refusal(error)); }
        finally { if (live.current) setBusy(null); }
    }

    if (!open) return null;
    const locked = disabled || busy !== null;
    return <View style={s.card} testID="video-own-audio">
        <Button testID="video-own-audio-choose" variant="secondary" label={t('app.music.video.own.attach')} disabled={locked} loading={busy === 'reading'} onPress={() => void choose()} />
        <Text variant="caption" tone="secondary">{status ?? t('app.music.video.own.hint')}</Text>
        {message ? <Text tone="danger" accessibilityRole="alert">{message}</Text> : null}
        {picked ? <View style={s.group}>
            <Text variant="bodyStrong">{ownAudioTitle(picked.name)}</Text>
            <PartPicker song={{ versionId: '', songId: '', jobId: '', title: picked.name }} fileUri={picked.uri} shape={false} durationMs={picked.durationMs} part={part} onPart={patch => { if (!locked) movePart(patch); }} />
            <Checkbox testID="video-own-audio-rights" accessibilityLabel={t('musicSources.rights')} checked={rights} disabled={locked} onChange={setRights}><Text>{t('musicSources.rights')}</Text></Checkbox>
            <Button testID="video-own-audio-use" label={t('app.music.video.own.use')} disabled={!rights || locked} loading={busy === 'uploading'} onPress={() => void use()} />
        </View> : null}
        {sources.length ? <View style={s.group}>
            <Text variant="bodyStrong" accessibilityRole="header">{t('app.music.video.own.list')}</Text>
            {sources.map(source => <View key={source.id} style={s.source}>
                <Text>{`${ownAudioTitle(source.filename)} · ${timeText(source.duration_seconds * 1000)}`}</Text>
                <View style={s.row}>
                    <Button variant="secondary" label={t('app.music.video.song.use')} accessibilityLabel={`${t('app.music.video.song.use')}: ${ownAudioTitle(source.filename)}`}
                        accessibilityState={{ selected: chosenId === source.id }} disabled={locked} onPress={() => void onUse(ownAudioSong(source))} />
                    <Button variant="tertiary" label={t('musicSources.removeNamed', { name: ownAudioTitle(source.filename) })} disabled={locked} onPress={() => void remove(source)} />
                </View>
            </View>)}
        </View> : null}
    </View>;
}
const sheets = themedStyles(p => ({
    card: { gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.lg, backgroundColor: p.surface },
    group: { gap: ds.space.sm },
    source: { gap: ds.space.xs, padding: ds.space.sm, borderRadius: ds.radius.md, backgroundColor: p.bgElevated2 },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
}));

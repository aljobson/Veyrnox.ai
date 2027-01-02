import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { Link, useFocusEffect } from 'expo-router';
import { Button, Text, useThemedStyles } from '../../ui';
import { LoadingSkeleton } from '../../LoadingSkeleton';
import { InlineMedia } from '../../InlineMedia';
import { GeneratedChip } from '../../library/GeneratedChip';
import { ApiError } from '../../../lib/api';
import { deleteCreation, isAlreadyGone } from '../../../lib/deleteCreation';
import { markCreationDeleted } from '../../../lib/deletedCreations';
import { deleteConfirmMessage, editsUsing } from '../../../lib/editsUsing';
import { formatLocale, rawText, t } from '../../../lib/i18n';
import { mediaApi } from '../../../lib/media';
import { saveOutput, shareOutput } from '../../../lib/output';
import { toVideoError } from '../../../lib/music/video/client';
import { saysNothingOfPress } from '../../../lib/music/video/shared';
import type { VideoAccount } from '../../../lib/music/video/useVideoAccount';
import { getCacheUser } from '../../../lib/appCache';
import { VideoError, videoSheets } from './VideoParts';
import { videoErrorText } from '../../../lib/music/video/text';

const IN_USE = ['used_by_post', 'used_by_cinema', 'used_by_library', 'used_by_music', 'used_by_music_video', 'job_in_progress', 'job_on_hold'];
type Asset = { url: string; mime: string; expiresAt: string | null; readAt: number };
// A link lasts 15 minutes and is asked for again before it ends.
const LINK_MS = 12 * 60_000;

/** One stored file of the video: its player, save, share, how long it is kept, the report link, and deleting it. */
export function VideoClip({ who, jobId, label, canDelete = false, onDeleted }: { who: VideoAccount; jobId: string; label: string; canDelete?: boolean; onDeleted?: () => void }) {
    const s = useThemedStyles(videoSheets);
    const [asset, setAsset] = useState<Asset | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [attempt, setAttempt] = useState(0);
    const [acting, setActing] = useState<'save' | 'share' | 'delete' | null>(null);
    const [note, setNote] = useState<string | null>(null);
    const [deleted, setDeleted] = useState(false);
    const asking = useRef(false);
    const live = useRef(true);
    useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
    useEffect(() => {
        let current = true;
        setError(null); setAsset(null);
        mediaApi(who.api).getAsset(jobId).then(a => { if (current) setAsset({ url: a.url, mime: a.mime_type, expiresAt: a.asset_expires_at ?? null, readAt: Date.now() }); },
            reason => { if (current) setError(reason); });
        return () => { current = false; };
    }, [who.api, jobId, attempt]);

    const readAt = asset?.readAt ?? 0;
    useFocusEffect(useCallback(() => { if (readAt && Date.now() - readAt > LINK_MS) setAttempt(n => n + 1); }, [readAt]));
    async function link(): Promise<string> {
        return asset && Date.now() - asset.readAt < LINK_MS ? asset.url : (await mediaApi(who.api).getAsset(jobId)).url;
    }
    async function use(kind: 'save' | 'share') {
        if (!asset || acting) return;
        setActing(kind); setNote(null);
        try {
            if (kind === 'share') await shareOutput(await link(), jobId, asset.mime);
            else setNote(t(await saveOutput(await link(), jobId, asset.mime) ? 'job.savedPhotos' : 'job.allowPhotos'));
        } catch { if (live.current) setNote(t(kind === 'save' ? 'job.saveFailed' : 'job.shareFailed')); }
        finally { if (live.current) setActing(null); }
    }
    async function remove() {
        setActing('delete'); setNote(null);
        const done = async () => { await markCreationDeleted(jobId, who.account); if (live.current) { setDeleted(true); onDeleted?.(); } };
        try { await deleteCreation(who.api, jobId); await done(); }
        catch (reason) {
            if (isAlreadyGone(reason)) { await done(); return; }
            if (!live.current) return;
            const problem = toVideoError(reason);
            setNote(IN_USE.includes(problem.code ?? '') ? t('app.music.video.clip.deleteInUse') : saysNothingOfPress(problem) ? videoErrorText(problem) : t('app.music.video.clip.deleteFailed'));
        } finally { if (live.current) setActing(null); }
    }
    async function askDelete() {
        if (asking.current || acting) return;
        asking.current = true;
        // An edit that uses this file is not touched by the delete, so the question says so.
        const count = await editsUsing(who.api, jobId);
        asking.current = false;
        if (!live.current || getCacheUser() !== who.account) return;
        Alert.alert(rawText(t('app.music.video.clip.deleteLabel', { name: label })),
            rawText(count === 0 ? t('app.music.video.clip.deleteHelp') : `${deleteConfirmMessage(count)}\n\n${t('app.music.video.clip.deleteHelp')}`), [
                { text: rawText(t('app.music.video.clip.keep')), style: 'cancel' },
                { text: rawText(t('app.music.video.clip.deleteConfirm')), style: 'destructive', onPress: () => void remove() },
            ]);
    }
    if (deleted) return <Text tone="tertiary" accessibilityLiveRegion="polite">{t('app.music.video.clip.deleted')}</Text>;
    if (error instanceof ApiError && error.code === 'held') return <Text tone="secondary">{t('app.music.video.clip.held')}</Text>;
    if (error instanceof ApiError && (error.status === 404 || error.status === 410)) return <Text tone="secondary">{t('app.music.video.clip.gone')}</Text>;
    if (error) return <VideoError error={toVideoError(error)} onRetry={() => setAttempt(n => n + 1)} />;
    if (!asset) return <LoadingSkeleton label={t('app.music.video.loading')} variant="rows" />;
    const named = (text: string) => `${rawText(text)}: ${rawText(label)}`;
    return <View style={s.group}>
        <InlineMedia key={asset.url} url={asset.url} renew={async () => (await mediaApi(who.api).getAsset(jobId)).url} label={label} />
        <GeneratedChip />
        {asset.expiresAt ? <Text variant="caption" tone="tertiary">{t('library.expires', { date: new Date(asset.expiresAt).toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) })}</Text> : null}
        <View style={s.row}>
            <Button variant="secondary" size="md" disabled={!!acting} loading={acting === 'save'} icon="download" label={t('job.savePhotos')} accessibilityLabel={named(t('job.savePhotos'))} onPress={() => void use('save')} />
            <Button variant="secondary" size="md" disabled={!!acting} loading={acting === 'share'} icon="export" label={t('cinema.share.share')} accessibilityLabel={named(t('cinema.share.share'))} onPress={() => void use('share')} />
            <Link href={{ pathname: '/report', params: { kind: 'job', id: jobId } }} asChild>
                <Button variant="tertiary" size="md" icon="flag" label={t('job.report')} accessibilityLabel={named(t('job.report'))} />
            </Link>
            {canDelete ? <Button variant="tertiary" tone="danger" size="md" disabled={!!acting} loading={acting === 'delete'} icon="trash" label={t('app.music.video.clip.delete')}
                accessibilityLabel={t('app.music.video.clip.deleteLabel', { name: label })} onPress={() => void askDelete()} /> : null}
        </View>
        <View style={s.group}>
            <Text variant="bodyStrong">{t('app.music.video.publish.title')}</Text>
            <Text variant="footnote" tone="secondary">{t('app.music.video.publish.help')}</Text>
            <Link href="/cinema/creator?kind=music-video" asChild>
                <Button variant="secondary" size="md" icon="broadcast" label={t('app.music.video.publish.action')} accessibilityLabel={named(t('app.music.video.publish.action'))} />
            </Link>
        </View>
        {note ? <Text tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
    </View>;
}

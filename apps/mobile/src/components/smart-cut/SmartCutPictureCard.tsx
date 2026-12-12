import { useEffect, useMemo, useRef, useState } from 'react';
import { Switch, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import type { Clip } from '../../lib/clipEdit';
import { plural, t } from '../../lib/i18n';
import { mediaApi } from '../../lib/media';
import { analysePicture, applyPictureFindings, samplePicture, type PictureFinding, type PictureRange } from '../../lib/smartCutPicture';
import { ds } from '../../theme';
import { Button, Card, Text, themedStyles, useThemedStyles } from '../ui';

const KIND_KEYS: Record<PictureRange['kind'], string> = {
    dark: 'app.smartCut.picture.kind.dark',
    blur: 'app.smartCut.picture.kind.blur',
    frozen: 'app.smartCut.picture.kind.frozen',
};
const clock = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}.${Math.floor((value % 1) * 10)}`;

/** Free on-device picture analysis. Only signed asset URLs are fetched; frames never leave the phone. */
export function SmartCutPictureCard({ clips, disabled = false, onApply, onBusyChange }: {
    readonly clips: readonly Clip[];
    readonly disabled?: boolean;
    readonly onApply: (clips: Clip[]) => void;
    readonly onBusyChange?: (busy: boolean) => void;
}) {
    const styles = useThemedStyles(sheets);
    const { api } = useAuth();
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    const [failed, setFailed] = useState(false);
    const [stored, setStored] = useState<{ signature: string; findings: PictureFinding[] } | null>(null);
    const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set());
    const [splitShots, setSplitShots] = useState(false);
    const [notice, setNotice] = useState('');
    const controller = useRef<AbortController | null>(null);
    const requestId = useRef(0);
    const signature = useMemo(() => clips.map((clip, index) => `${index}:${clip.jobId}:${clip.start}:${clip.end}`).join('|'), [clips]);
    const findings = stored?.signature === signature ? stored.findings : null;

    useEffect(() => {
        onBusyChange?.(running);
        return () => onBusyChange?.(false);
    }, [onBusyChange, running]);
    useEffect(() => () => {
        requestId.current += 1;
        controller.current?.abort();
    }, []);
    useEffect(() => {
        requestId.current += 1;
        controller.current?.abort();
        controller.current = null;
        setRunning(false);
        setFailed(false);
        setProgress(0);
        setNotice('');
    }, [signature]);

    async function check() {
        if (disabled || running || !clips.length) return;
        controller.current?.abort();
        const currentRequest = ++requestId.current;
        const abort = new AbortController();
        controller.current = abort;
        setRunning(true);
        setFailed(false);
        setStored(null);
        setSkipped(new Set());
        setNotice('');
        setProgress(0);
        const checkedSignature = signature;
        const isCurrent = () => requestId.current === currentRequest && !abort.signal.aborted;
        try {
            const next: PictureFinding[] = [];
            for (const [clipIndex, clip] of clips.entries()) {
                if (!isCurrent()) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
                if (!(clip.end - clip.start > 0.5)) { next.push({ clipIndex, shotChanges: [], flagged: [] }); continue; }
                const asset = await mediaApi(api).getAsset(clip.jobId);
                if (!asset.mime_type.startsWith('video/')) throw new Error('picture_unreadable');
                const sampled = await samplePicture({
                    url: asset.url,
                    start: clip.start,
                    end: clip.end,
                    signal: abort.signal,
                    onProgress: share => { if (isCurrent()) setProgress((clipIndex + share) / clips.length); },
                });
                next.push({ clipIndex, ...analysePicture(sampled.frames, sampled.step, clip.end) });
            }
            if (isCurrent() && checkedSignature === signature) {
                setStored({ signature: checkedSignature, findings: next });
                setSkipped(new Set());
                setProgress(1);
            }
        } catch (error) {
            if (isCurrent() && !(error instanceof Error && error.name === 'AbortError')) setFailed(true);
        } finally {
            if (requestId.current === currentRequest) {
                if (controller.current === abort) controller.current = null;
                setRunning(false);
            }
        }
    }

    const rows = (findings ?? []).flatMap(found => found.flagged.map((range, rangeIndex) => ({ range, clipIndex: found.clipIndex, rangeIndex, key: `${found.clipIndex}:${rangeIndex}` })));
    const shotTotal = (findings ?? []).reduce((sum, found) => sum + found.shotChanges.length, 0);
    const chosen = rows.filter(row => !skipped.has(row.key));

    function toggle(key: string, keep: boolean) {
        setSkipped(current => {
            const next = new Set(current);
            if (keep) next.delete(key); else next.add(key);
            return next;
        });
    }
    function apply() {
        if (!findings) return;
        const next = applyPictureFindings(clips, findings, skipped, splitShots);
        if (!next) { setNotice(t('app.smartCut.picture.limits')); return; }
        setNotice('');
        onApply(next);
    }

    return <Card style={styles.card}>
        <Text variant="caption" tone="accent">{t('app.smartCut.picture.eyebrow')}</Text>
        <Text variant="bodyStrong">{t('app.smartCut.picture.title')}</Text>
        <Text variant="footnote" tone="secondary">{t('app.smartCut.picture.intro')}</Text>
        <View style={styles.actions}>
            {running
                ? <Button label={t('app.smartCut.picture.stop')} variant="secondary" onPress={() => controller.current?.abort()} />
                : <Button label={t(findings ? 'app.smartCut.picture.again' : 'app.smartCut.picture.run')} disabled={disabled || !clips.length} onPress={() => void check()} />}
        </View>
        {running ? <Text accessibilityRole="text" tone="secondary">{t('app.smartCut.picture.running', { percent: Math.round(progress * 100) })}</Text> : null}
        {failed && !findings ? <Text accessibilityRole="alert" tone="danger">{t('app.smartCut.picture.unreadable')}</Text> : null}
        {findings && !running ? <View style={styles.stack}>
            <Text variant="bodyStrong">{t('app.smartCut.picture.shots', { count: shotTotal })}</Text>
            {!rows.length ? <Text tone="secondary">{t('app.smartCut.picture.none')}</Text> : rows.map(row => <View key={row.key} style={styles.row}>
                <View style={styles.copy}>
                    <Text variant="bodyStrong">{t(KIND_KEYS[row.range.kind])}</Text>
                    <Text variant="footnote" tone="secondary">{clips[row.clipIndex]?.label} · {clock(row.range.start)}–{clock(row.range.end)}</Text>
                </View>
                <Switch accessibilityLabel={`${t(KIND_KEYS[row.range.kind])} ${clock(row.range.start)}–${clock(row.range.end)}`} disabled={disabled} value={!skipped.has(row.key)} onValueChange={value => toggle(row.key, value)} />
            </View>)}
            {shotTotal > 0 ? <View style={styles.row}>
                <Text style={styles.copy}>{t('app.smartCut.picture.split')}</Text>
                <Switch accessibilityLabel={t('app.smartCut.picture.split')} disabled={disabled} value={splitShots} onValueChange={setSplitShots} />
            </View> : null}
            {chosen.length || (splitShots && shotTotal) ? <Button label={chosen.length ? plural('app.smartCut.picture.apply', chosen.length) : t('app.smartCut.picture.applySplit')} disabled={disabled} onPress={apply} /> : null}
        </View> : null}
        {notice ? <Text tone="secondary">{notice}</Text> : null}
    </Card>;
}

const sheets = themedStyles(p => ({
    card: { gap: ds.space.sm },
    stack: { gap: ds.space.sm },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.md, borderTopWidth: 1, borderTopColor: p.borderSubtle, paddingTop: ds.space.sm },
    copy: { flex: 1 },
}));

import { optionsFor } from '../../lib/createOptions';
import { FinishedShapeWarning } from './SmartCutShapeHint';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Text, Button, Card, themedStyles, useThemedStyles } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';
import { GenerationProgress } from '../GenerationProgress';
import { Shimmer } from '../LoadingSkeleton';
import { ds } from '../../theme';
import { InlineMedia } from '../InlineMedia';
import { GeneratedChip } from '../library/GeneratedChip';
import { useJobResult, soundPassFor } from '../../lib/createResult';
import { stageCreativeSourceHandoff } from '../../lib/creativeSourceHandoff';
import { captureCelebrationAccount, isCelebrationAccountCurrent, celebrateOutput, noteFailedOutput } from '../../lib/celebrate';
import { subscribeCacheUser } from '../../lib/appCache';
import { settleFirstMilestones } from '../../lib/milestoneHistory';
import { parseRatio } from '../../lib/templateHandoff';
import type { ApiClient } from '../../lib/api';
import { mediaApi, type CatalogModel, type Kind } from '../../lib/media';
import { plural, t } from '../../lib/i18n';
import { failedJobMessage } from '../../lib/failedJob';
import { usePersistentAudioQueue } from '../music/PersistentAudioQueueContext';

export interface ResultGroup { readonly id: string; readonly size: number; readonly index: number }
export interface ResultBatch {
    ids: string[]; modelId: string; kind: Kind | null; aspect: string | null; duration: number | null; count: number;
    prompt?: string; momentId?: string;
    // Results drawn one by one but made in one press share a group, so one Ready moment covers them all.
    group?: ResultGroup;
}

export function CreateResult({ api, batch, catalog, onTerminal }: { api: ApiClient; batch: ResultBatch; catalog: CatalogModel[]; onTerminal: (state: 'succeeded' | 'failed') => void }) {
    const styles = useThemedStyles(sheets);
    const [accountToken] = useState(captureCelebrationAccount);
    const apiRef = useRef(api);
    useLayoutEffect(() => { apiRef.current = api; }, [api]);
    const lifetime = useRef<{ live: boolean; token: ReturnType<typeof captureCelebrationAccount>; jobs: Set<string> } | null>(null);
    // Ready tiles report success in passive effects, so their lifetime must already be active.
    useLayoutEffect(() => {
        const run = { live: isCelebrationAccountCurrent(accountToken), token: accountToken, jobs: new Set<string>() };
        lifetime.current = run;
        const off = subscribeCacheUser(() => { if (!isCelebrationAccountCurrent(run.token)) run.live = false; });
        return () => { run.live = false; off(); };
    }, [accountToken]);
    const celebrate = (id: string, asset: { mime_type: string; url?: string }, credits?: number) => {
        const run = lifetime.current;
        if (!run?.live || !isCelebrationAccountCurrent(run.token) || run.jobs.has(id)) return;
        run.jobs.add(id);
        void settleFirstMilestones(apiRef.current, catalog, run.token).then(() => {
            if (run.live && isCelebrationAccountCurrent(run.token)) celebrateOutput(id, asset.mime_type, true, run.token, {
                url: asset.url,
                credits: Number.isFinite(credits) ? credits : null,
                modelId: batch.modelId,
                prompt: batch.prompt,
                momentId: batch.group?.id ?? batch.momentId,
                count: batch.group?.size ?? batch.count,
                index: batch.group?.index ?? batch.ids.indexOf(id),
            });
        });
    };
    return <View style={batch.count > 1 ? styles.grid : styles.single}>{batch.ids.map(id => <ResultTile key={id} api={api} id={id} batch={batch} catalog={catalog} onTerminal={onTerminal} onSuccess={celebrate} />)}</View>;
}
function ResultTile({ api, id, batch, catalog, onTerminal, onSuccess }: { api: ApiClient; id: string; batch: ResultBatch; catalog: CatalogModel[]; onTerminal: (state: 'succeeded' | 'failed') => void; onSuccess: (id: string, asset: { mime_type: string; url?: string }, credits?: number) => void }) {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const result = useJobResult(api, id);
    const queue = usePersistentAudioQueue();
    const success = useRef(onSuccess); success.current = onSuccess;
    const callback = useRef(onTerminal); callback.current = onTerminal;
    const terminal = result.state === 'succeeded' || result.state === 'failed';
    const refunded = result.job?.refunded;
    useEffect(() => {
        if (!terminal || !result.job) return;
        if (result.state === 'failed') noteFailedOutput(id, result.job.credits, result.job.refunded);
        callback.current(result.state as 'succeeded' | 'failed');
    }, [id, result.state, terminal, !!result.job, refunded]);
    useEffect(() => { if (result.asset) success.current(id, result.asset, result.job?.credits); }, [id, result.asset, result.job?.credits]);
    const file = result.asset;
    const generatedModel = catalog.find(model => model.id === batch.modelId);
    const queueSource = generatedModel?.modality.includes('music') ? 'music'
        : generatedModel?.modality.includes('dialogue') ? 'dialogue'
        : generatedModel && (generatedModel.modality.includes('speech') || generatedModel.modality.includes('voice')) ? 'speech' : null;
    const requestedAspect = generatedModel && optionsFor(generatedModel).aspects.includes(batch.aspect ?? '') ? batch.aspect : null;
    // A 2-up grid only suits finished pictures. A job still running (or failed) takes the full row, so its text and bar
    // are not squeezed into half the screen inside a square frame.
    const batchTile = batch.count > 1 && !!file;
    const player = !!file && !result.held && file.mime_type.startsWith('video/');
    const open = () => router.push({ pathname: '/job/[id]', params: { id, fromCreate: '1' } });
    const sound = !batchTile ? soundPassFor({ catalog, modelId: batch.modelId, durationSeconds: batch.duration, result }) : null;
    function addSound() {
        const sourceHandoff = stageCreativeSourceHandoff({ recipe: 'sound-pass', modelId: 'mmaudio-v2-video', uploaded: {}, fromLibrary: {}, references: [{ slot: 'video', origin: 'asset', asset_id: id }] });
        router.push({ pathname: '/create/[modelId]', params: { modelId: 'mmaudio-v2-video', recipe: 'sound-pass', sourceHandoff, prompt: t('libraryCreate.soundPrompt') } });
    }
    const failure = refunded === true ? result.job?.credits ? plural('library.refunded', result.job.credits) : t('library.refundedFree') : t('library.status.failed');
    return <Card style={[styles.card, batchTile && styles.tile]}>
        <View testID="result-frame" style={[styles.frame, player ? null : batchTile ? { aspectRatio: 1 } : batch.kind === 'audio' ? { minHeight: 120, paddingVertical: 8 } : { aspectRatio: parseRatio(batch.aspect) ?? (batch.kind === 'video' ? 16 / 9 : 1) }]}>
            {result.held ? <><Text accessibilityRole="header">{t('library.status.held')}</Text><Text>{t('libraryCreate.heldBody')}</Text></>
                : result.error ? <Text tone="danger">{t('job.checkError')}</Text>
                : file ? <>{file.output_stems?.length ? <Text>{t('libraryCreate.stems')}</Text> : file.mime_type.startsWith('image/') ? <Image source={{ uri: file.url }} cachePolicy="memory" contentFit="contain" style={styles.image} accessible accessibilityRole="image" accessibilityLabel={t('job.title')} /> : <InlineMedia url={file.url} renew={async () => (await mediaApi(api).getAsset(id)).url} audio={!file.mime_type.startsWith('video/')} label={t(file.mime_type.startsWith('video/') ? 'job.playVideo' : 'job.playAudio')} />}<GeneratedChip /></>
                : result.state === 'failed' ? <Text tone="danger">{result.job?.error_code === 'user_cancelled'
                    ? failure : failedJobMessage(result.job?.error_code, refunded, failure)}</Text>
                : <><Shimmer /><Text style={styles.centred}>{t(result.state === 'queued' ? 'job.queued' : 'job.running')}</Text><GenerationProgress jobId={id} modelId={batch.modelId} kind={batch.kind} compact={batchTile} leaveNote={false} /><Text style={styles.centred}>{t('job.keepsRunning')}</Text></>}
        </View>
        {result.state === 'succeeded' && file?.mime_type.startsWith('video/') && !result.held ? <FinishedShapeWarning api={api} id={id} requested={requestedAspect} /> : null}
        <Button variant="secondary" label={t('publishReporting.open')} onPress={open} />
        {result.state === 'succeeded' && file?.mime_type.startsWith('audio/') && queue?.ownedEnabled && queueSource ? <Button variant="secondary" label={t('music.queue.add')}
            onPress={() => queue.addOwned({ jobId: id, title: generatedModel?.name || t('music.queue.generatedAudio'), source: queueSource })} /> : null}
        {sound?.kind === 'tooLong' ? <Text>{t('libraryCreate.soundTooLong', { seconds: String(sound.seconds) })}</Text> : sound ? <Card>
            <Text variant="caption">{t('libraryCreate.soundEyebrow')}</Text><Text accessibilityRole="header" variant="title3">{t('libraryCreate.soundTitle')}</Text>
            <Text>{t('libraryCreate.soundHelp')}</Text><Button label={t('libraryCreate.soundAction')} onPress={addSound} />
        </Card> : null}
    </Card>;
}
const COST_RISE = 6;
// The cost figure on the Create form: when a setting changes the price, the new figure fades in and rises into place.
// Presentation only; with reduced motion the figure simply changes.
export function CostTick({ value, children }: { value: number; children: ReactNode }) {
    const reduced = useReducedMotion();
    const tick = useRef(new Animated.Value(1)).current;
    const shown = useRef(value);
    // A layout effect, so the new figure is hidden before it is painted (no one-frame flash at full opacity).
    useLayoutEffect(() => {
        if (shown.current === value) return;
        shown.current = value;
        if (reduced) return;
        tick.setValue(0);
        const run = Animated.timing(tick, { toValue: 1, duration: ds.motion.state, easing: Easing.out(Easing.cubic), useNativeDriver: true });
        run.start();
        return () => { run.stop(); tick.setValue(1); };
    }, [value, reduced, tick]);
    return <Animated.View style={{ opacity: tick, transform: [{ translateY: tick.interpolate({ inputRange: [0, 1], outputRange: [COST_RISE, 0] }) }] }}>{children}</Animated.View>;
}
const sheets = themedStyles(p => ({
    single: { gap: 12 }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    card: { padding: 8, gap: 8 }, tile: { width: '48%' }, frame: { width: '100%', justifyContent: 'center', alignItems: 'center', overflow: 'hidden', backgroundColor: p.bgElevated1 },
    image: { width: '100%', height: '100%' },
    // The progress lines sit under the centred character and title, so they centre too.
    centred: { textAlign: 'center', paddingHorizontal: 8 },
}));

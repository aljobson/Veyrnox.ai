import { t } from '../../lib/i18n';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useAuth } from '../../auth/AuthProvider';
import { getCacheUser } from '../../lib/appCache';
import { offers, type Tile } from '../../lib/canvasV2';
import { fetchAllCatalog, mediaApi, textInput, type CatalogModel } from '../../lib/media';
import { optionsFor, settingsInputs } from '../../lib/createOptions';
import { generationMessage, isPriceRefusal, unknownGenerationOutcome } from '../../lib/generationSubmit';
import { useFreeLeftState } from '../../lib/useFreeLeft';
import { useIsOffline } from '../OfflineBanner';
import { publishBalance } from '../../lib/balanceEvents';
import { Preview } from './Preview';
import { Key, mint, ui } from './Controls';

type Props = {
    node: Tile;
    inputs: Tile[];
    balance: number | null;
    patch: (updates: Partial<Tile>) => Promise<void>;
    unlink: (id: string) => void;
    close: () => void;
    lock: (busy: boolean) => void;
};
export function Composer({ node, inputs, patch, balance, unlink, close, lock }: Props) {
    const offline = useIsOffline();
    const { api, beginSessionTask } = useAuth();
    const [models, setModels] = useState<CatalogModel[]>(),
        [revision, refresh] = useState(0),
        [message, say] = useState('');
    useAnnouncement(message || null, { everywhere: true });
    const [busy, setBusy] = useState(false),
        [agreed, agree] = useState(false);
    const sending = useRef(false);
    const { left, loading } = useFreeLeftState(revision);
    useEffect(() => {
        let live = true;
        fetchAllCatalog({ freshOnly: true }).then(
            (list) => {
                if (live) setModels(list);
            },
            () => {
                if (live) setModels([]);
            },
        );
        return () => {
            live = false;
        };
    }, [revision]);
    const files = inputs.filter((n) => n.type !== 'prompt');
    const prompt = [...inputs.filter((n) => n.type === 'prompt').map((n) => n.body.trim()), node.body.trim()]
        .filter(Boolean)
        .join('\n\n');
    // Show prompt-only quotes for the example without silently dropping references at submission.
    const exampleInputs = files.some(n => n.media?.staticSrc && !n.media.jobId);
    const choices = offers(models ?? [], node.type, exampleInputs ? [] : files, left, node.settings?.duration);
    const choice = node.model ? choices.find((c) => c.model.id === node.model) : choices[0];
    const cheaper =
        choice &&
        choices
            .filter((c) => c.price < choice.price)
            .sort((a, b) => a.price - b.price)[0];
    const max = choice ? (textInput(choice.model)?.max ?? 0) : 12000;
    const retry = node.run?.idempotencyKey && !node.run.jobId ? node.run.idempotencyKey : undefined;
    const locked = busy || !!retry;
    const ready =
        !offline &&
        !exampleInputs &&
        !!choice &&
        !loading &&
        !busy &&
        !!node.body.trim() &&
        prompt.length <= max &&
        (!files.length || agreed) &&
        balance !== null &&
        balance >= choice.price &&
        (!retry || node.run?.confirmedCredits === choice.price);
    const reload = () => {
        setModels(undefined);
        refresh((r) => r + 1);
    };
    async function create() {
        const owner = getCacheUser();
        if (!ready || !choice || sending.current || !owner) return;
        sending.current = true;
        setBusy(true);
        lock(true);
        say('');
        const task = beginSessionTask();
        const key = retry ?? randomUUID();
        const { model, price, assets, seconds } = choice;
        const run = { state: 'submitting' as const, idempotencyKey: key, confirmedCredits: price };
        try {
            // Persist before sending. A lost reply can only be replayed with this same key.
            await patch({ model: model.id, run, settings: choice.clipSeconds ? { ...node.settings, duration: choice.clipSeconds } : undefined });
            if (!task.current()) return;
            const result = await mediaApi(api).createGeneration({
                modelId: model.id,
                prompt,
                durationSeconds: seconds,
                assets,
                sourceRights: files.length ? agreed : undefined,
                analyticsKind: node.type === 'audio' ? 'audio' : node.type === 'video' ? 'video' : 'image',
                confirmedCredits: price,
                maxCharge: price,
                idempotencyKey: key,
                extraInputs: settingsInputs(optionsFor(model), { seed: '', negative: '', aspect: null }),
            });
            if (!task.current()) return;
            if (result.balance_after !== undefined) publishBalance(owner, result.balance_after);
            await patch({ run: { ...run, state: 'queued', jobId: result.job_id } });
            close();
        } catch (e) {
            if (!task.current()) return;
            if (!unknownGenerationOutcome(e) && (!retry || isPriceRefusal(e)))
                await patch({ run: undefined }).catch(() => undefined);
            if (isPriceRefusal(e)) {
                reload();
                say('Price changed. Review the updated price before creating.');
            } else
                say(
                    unknownGenerationOutcome(e)
                        ? 'Check your Library before retrying. Retry uses the same request.'
                        : generationMessage(e),
                );
        } finally {
            sending.current = false;
            setBusy(false);
            lock(false);
        }
    }
    return (
        <>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 12 }}>
                <TextInput
                    accessibilityLabel={t('canvas.title')}
                    value={node.title}
                    onChangeText={(title) => void patch({ title })}
                    maxLength={120}
                    style={ui.input}
                />
                {inputs.map((n) => (
                    <View key={n.id} style={ui.row}>
                        <View style={{ width: 84, height: 54, overflow: 'hidden' }}>
                            <Preview node={n} />
                        </View>
                        <Text style={[ui.hint, { flex: 1 }]}>
                            {n.title}
                            {n.type === 'prompt' ? ' · ' + t('editor.text') : ''}
                        </Text>
                        <Key label={t('accounts.disconnectAction')} disabled={locked} onPress={() => unlink(n.id)} />
                    </View>
                ))}
                <TextInput
                    accessibilityLabel={t('explore.promptPlaceholder')}
                    editable={!locked}
                    placeholder={t('explore.promptPlaceholder')}
                    placeholderTextColor="#B6BBC5"
                    multiline
                    maxLength={12000}
                    value={node.body}
                    style={[ui.input, { minHeight: 100, textAlignVertical: 'top' }]}
                    onChangeText={(body) => void patch({ body })}
                />
                {node.type !== 'prompt' && (
                    <>
                        <Text style={ui.hint}>
                            {prompt.length} / {max}
                        </Text>
                        {!models || loading ? (
                            <Text style={ui.hint}>{t('canvas.checking')}</Text>
                        ) : !models.length ? (
                            <Key label={t('canvas.prices')} onPress={reload} />
                        ) : (
                            <>
                                {(!choice || exampleInputs) && (
                                    <Text style={ui.hint}>
                                        {files.some((n) => !n.media?.jobId)
                                            ? t('canvas.invalidInputs')
                                            : t('canvas.noModel')}
                                    </Text>
                                )}
                                {cheaper && (
                                    <Key
                                        label={
                                            t('canvas.switchTo') +
                                            ' ' +
                                            cheaper.model.name +
                                            (cheaper.clipSeconds ? ' · ' + cheaper.clipSeconds + ' ' + t('canvas.seconds') : '') +
                                            ' · ' +
                                            cheaper.price +
                                            ' ' +
                                            t('canvas.credits')
                                        }
                                        disabled={locked}
                                        onPress={() => void patch({ model: cheaper.model.id })}
                                    />
                                )}
                                {choices.map((c) => (
                                    <Key
                                        key={c.model.id}
                                        selected={choice === c}
                                        disabled={locked}
                                        label={
                                            (c === choices[0] && Number.isFinite(c.rank)
                                                ? t('facelessReel.pacing.fast.label') + ' · '
                                                : '') +
                                            c.model.name +
                                            (c.clipSeconds ? ' · ' + c.clipSeconds + ' ' + t('canvas.seconds') : '') +
                                            ' · ' +
                                            c.price +
                                            ' ' +
                                            t('canvas.credits')
                                        }
                                        onPress={() => void patch({ model: c.model.id })}
                                    />
                                ))}
                                {!!files.length && !exampleInputs && !!choice && (
                                    <Key
                                        selected={agreed}
                                        label={agreed ? t('canvas.rights') : t('canvas.agree')}
                                        onPress={() => agree(!agreed)}
                                    />
                                )}
                            </>
                        )}
                    </>
                )}
            </ScrollView>
            {node.type !== 'prompt' && (
                <Text style={ui.hint}>
                    {offline
                        ? t('canvas.offline')
                        : retry
                          ? t('canvas.retryHint')
                          : choice && balance !== null && balance < choice.price
                            ? t('canvas.insufficient')
                            : t('canvas.charge')}
                </Text>
            )}
            {!!message && <Text style={[ui.hint, { color: mint }]}>{message}</Text>}
            {node.type === 'prompt' ? (
                <Key primary label={t('job.succeeded')} onPress={close} />
            ) : (
                <View style={[ui.row, { justifyContent: 'space-between' }]}>
                    <Text style={ui.hint}>
                        {balance ?? '…'} {t('canvas.left')}
                    </Text>
                    <Key
                        primary
                        disabled={!ready}
                        label={
                            busy
                                ? t('dialogue.submitting')
                                : (retry ? t('beat.retry') : t('label.Create')) +
                                  (choice && !loading ? ' · ' + choice.price + ' ' + t('canvas.credits') : '')
                        }
                        onPress={create}
                    />
                </View>
            )}
        </>
    );
}

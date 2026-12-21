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
    const choices = offers(models ?? [], node.type, files, left, node.settings?.duration);
    const choice = node.model ? choices.find((c) => c.model.id === node.model) : choices[0];
    const cheaper =
        choice &&
        choices.filter((c) => c.price < choice.price && c.seconds === choice.seconds).sort((a, b) => a.price - b.price)[0];
    const max = choice ? (textInput(choice.model)?.max ?? 0) : 12000;
    const retry = node.run?.idempotencyKey && !node.run.jobId ? node.run.idempotencyKey : undefined;
    const locked = busy || !!retry;
    const ready =
        !offline &&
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
            await patch({ model: model.id, run, settings: seconds ? { duration: seconds } : undefined });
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
                    accessibilityLabel="Node title"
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
                            {n.type === 'prompt' ? ' · Text' : ''}
                        </Text>
                        <Key label="Disconnect" disabled={locked} onPress={() => unlink(n.id)} />
                    </View>
                ))}
                <TextInput
                    accessibilityLabel="Describe what to create"
                    editable={!locked}
                    placeholder="Describe what to create"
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
                            <Text style={ui.hint}>Checking prices…</Text>
                        ) : !models.length ? (
                            <Key label="Prices unavailable · Retry" onPress={reload} />
                        ) : (
                            <>
                                {!choice && (
                                    <Text style={ui.hint}>
                                        {files.some((n) => !n.media?.jobId)
                                            ? 'Example and unfinished inputs cannot be sent. Disconnect them or link a finished Library asset.'
                                            : 'No matching model selected. Check inputs and duration.'}
                                    </Text>
                                )}
                                {node.settings?.duration === 30 && (
                                    <Text style={ui.hint}>
                                        30 s with sound is a storyboard target. Add a new Video node for a shorter shot.
                                    </Text>
                                )}
                                {cheaper && (
                                    <Key
                                        label={'Switch to ' + cheaper.model.name + ' · ' + cheaper.price + ' credits'}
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
                                            (c === choices[0] && Number.isFinite(c.rank) ? 'Fast · ' : '') +
                                            c.model.name +
                                            (c.seconds ? ' · ' + c.seconds + ' s' : '') +
                                            ' · ' +
                                            c.price +
                                            ' credits'
                                        }
                                        onPress={() => void patch({ model: c.model.id })}
                                    />
                                ))}
                                {!!files.length && !!choice && (
                                    <Key
                                        selected={agreed}
                                        label={agreed ? 'Rights confirmed' : 'I have rights to use these files'}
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
                        ? 'Offline · Connect to create'
                        : retry
                          ? 'Check Library first. Retry uses the same request.'
                          : choice && balance !== null && balance < choice.price
                            ? 'Not enough credits'
                            : 'Only this node will run. Check Library for charges if creation fails.'}
                </Text>
            )}
            {!!message && (
                <Text accessibilityRole="alert" style={[ui.hint, { color: mint }]}>
                    {message}
                </Text>
            )}
            {node.type === 'prompt' ? (
                <Key primary label="Done" onPress={close} />
            ) : (
                <View style={[ui.row, { justifyContent: 'space-between' }]}>
                    <Text style={ui.hint}>{balance ?? '…'} credits left</Text>
                    <Key
                        primary
                        disabled={!ready}
                        label={
                            busy
                                ? 'Submitting…'
                                : (retry ? 'Retry' : 'Create') +
                                  (choice && !loading ? ' · ' + choice.price + ' credits' : '')
                        }
                        onPress={create}
                    />
                </View>
            )}
        </>
    );
}

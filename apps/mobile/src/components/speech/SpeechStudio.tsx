import { ds } from '../../theme';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Chip, Text, themedStyles, useThemedStyles } from '../ui';
import { SafeKeyboardFormScrollView } from '../SafeContentScrollView';
import { headerCreditsOptions } from '../HeaderChips';
import { PromptBox } from '../create/PromptBox';
import { OptionChip, OptionChipRow } from '../create/OptionChip';
import { OptionChoices, OptionList, useOptionLists } from '../create/OptionList';
import { ComposerStatus } from '../create/ComposerStatus';
import { shortfall } from '../../lib/lowBalance';
import { CreateResult } from '../create/CreateResult';
import { ModelUnavailable } from '../create/ModelUnavailable';
import { fetchCatalog, estimateCredits, type CatalogModel } from '../../lib/media';
import { useBalance } from '../../lib/useBalance';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { plural, t } from '../../lib/i18n';
import { Example } from '../ExampleCard';
import { creativeFeature } from '../../lib/creativeFeatures';
import { DEFAULT_TTS_SETTINGS, defaultSpeechSettings, speechContractFor, TTS_EXAMPLES, auditionCost, toggleAuditionVoice, voiceAuditionScript, type SpeechSettings } from '../../lib/speech/shared';
import { buildSpeechRequest, insertCue, validateSpeech } from '../../lib/speech/studio';
import { auditionQuote, buildAuditionRequest, validateAudition } from '../../lib/speech/audition';
import { AuditionBoard } from './AuditionBoard';
import { AuditionResults } from './AuditionResults';
import { speechModel, speechModels } from '../../lib/speech/model';
import { speechLayout } from './SpeechFields';
import { VoicePicker } from './VoicePicker';
import { SpeechControls } from './SpeechControls';
import { InsertBar } from './InsertBar';
import { SpeechPricePanel } from './SpeechPricePanel';
import { useSpeechSubmission } from './useSpeechSubmission';
import { useStudioReopen } from './useStudioReopen';
import { restoreSpeech } from '../../lib/speech/restore';

// The owned example still, shown before the first script so the result is visible up front.
const textToSpeechExample = creativeFeature('text-to-speech');

export function SpeechStudio({ reopen, retired = false }: { reopen?: string | string[]; retired?: boolean }) {
    const { api } = useAuth();
    const router = useRouter();
    const styles = useThemedStyles(sheets);
    const balance = useBalance();
    const [catalog, setCatalog] = useState<CatalogModel[] | null>(null);
    const [catalogError, setCatalogError] = useState<string | null>(null);
    const [modelId, setModelId] = useState('minimax-speech-2.6-hd');
    const contract = speechContractFor(modelId)!;
    const isQwen = modelId === 'qwen3-tts';
    const availableModels = speechModels(catalog ?? []);
    const lists = useOptionLists<'model' | 'examples' | 'voice' | 'more'>(), modelList = lists.list('model'), examples = lists.list('examples'), voiceList = lists.list('voice');
    const [script, setScript] = useState('');
    const [settings, setSettings] = useState<SpeechSettings>({ ...DEFAULT_TTS_SETTINGS });
    const [voices, setVoices] = useState<string[]>([]);
    const [movedTo, setMovedTo] = useState<string | null>(null);
    const { pending, sending, busy, result, visibleJobs, complete, error, setError, priceFor, resetAttempt, editAttempt, generate, settled } = useSpeechSubmission(api, () => {
        setMovedTo(null); setScript(''); setSettings(defaultSpeechSettings(modelId)); setVoices([]);
    });
    const restored = useStudioReopen(reopen, request => {
        const now = speechModel(catalog ?? []);
        // The job says its model is no longer sold (not just missing today): keep only the words, on today's default model with its own voice.
        // The old voice, voice sample and controls never come along. A text over the new limit stays whole; the form says so.
        if (retired && now && !catalog?.some(m => m.id === request?.modelId)) {
            if (typeof request?.prompt !== 'string' || !request.prompt.trim()) return false;
            setModelId(now.id); setScript(request.prompt); setSettings(defaultSpeechSettings(now.id)); setVoices([]); setMovedTo(now.name); return true;
        }
        const saved = restoreSpeech(request);
        if (!saved) return false;
        if (!speechModel(catalog ?? [], request.modelId)) return false;
        setModelId(request.modelId);
        setScript(saved.script); setSettings(saved.settings); setVoices([]); return true;
    }, () => { resetAttempt(); setMovedTo(null); setScript(''); setSettings(defaultSpeechSettings(modelId)); setVoices([]); }, jobId => pending.current.markDelivered(jobId), catalog !== null);
    useAnnouncement(error ?? (busy ? t('speech.submitting') : result || complete ? t('speech.accepted') : null));
    useEffect(() => {
        let live = true;
        void fetchCatalog().then(rows => { if (live) { setCatalog(rows); const first = speechModel(rows); if (first) { setModelId(first.id); setSettings(defaultSpeechSettings(first.id)); } } }).catch(() => { if (live) setCatalogError(t('form.modelLoad')); });
        return () => { live = false; };
    }, []);
    function editScript(next: string) {
        if (sending.current || restored.loading) return;
        editAttempt(next.trim() !== script.trim()); setScript(next); restored.dismiss();
    }
    function editSettings(next: SpeechSettings) {
        if (sending.current || restored.loading) return;
        const effectiveNext = voices.length > 0 ? { ...next, voice: settings.voice } : next;
        editAttempt(JSON.stringify(effectiveNext) !== JSON.stringify(settings));
        setSettings(next); restored.dismiss();
    }
    function editVoices(next: string[]) {
        if (sending.current || restored.loading || JSON.stringify(next) === JSON.stringify(voices)) return;
        editAttempt(true); setVoices(next); restored.dismiss();
    }
    function testVoice(voice: string) {
        if (sending.current || restored.loading) return;
        const nextScript = voiceAuditionScript();
        editAttempt(script.trim() !== nextScript.trim() || (voices.length === 0 && settings.voice !== voice));
        setSettings({ ...settings, voice }); setScript(nextScript); restored.dismiss();
    }
    const model = speechModel(catalog ?? [], modelId);
    if (!model) return <ModelUnavailable title={t('speech.title')} recovery={{ label: t('speech.back'), onPress: () => router.canGoBack() ? router.back() : router.replace('/audio') }} fromTemplate={false} error={catalogError ?? (catalog ? t('form.modelGone') : null)} />;
    const boardActive = !isQwen && voices.length > 0, count = boardActive ? voices.length : 1;
    const validation = boardActive ? validateAudition(script, settings, voices) : validateSpeech(script, settings, modelId);
    const unpriced = validation ? null : boardActive ? buildAuditionRequest(script, settings, voices, model) : buildSpeechRequest(script, settings, model);
    const unit = priceFor(unpriced, count) ?? estimateCredits(model, null);
    const request = unpriced ? { ...unpriced, confirmedCredits: unit } : null;
    const jobs = visibleJobs(request, voices);
    const price = boardActive ? auditionCost(unit, voices) : unit;
    const quote = request ? boardActive ? auditionQuote(pending.current, request, unit) : pending.current.snapshot(request, 1, unit, 0)
        : { total: price, payable: price, ceilings: Array(count).fill(unit) };
    const showRemaining = quote.total !== price || jobs.length > 0 || !!request && pending.current.hasUnknownOutcome(request, count);
    const missing = shortfall(balance, quote.payable);
    const footer = !result && !complete ? <SpeechPricePanel price={boardActive ? price : quote.total}
        audition={boardActive ? { count, unit, remaining: showRemaining ? quote.total : null } : undefined}
        payable={quote.payable} balance={balance} disabled={!!validation || restored.loading} busy={busy}
        onGenerate={() => { restored.dismiss(); void generate(request, model, voices, quote, balance); }} onCredits={() => router.push('/credits')} /> : undefined;
    return <SafeKeyboardFormScrollView style={styles.screen} contentContainerStyle={styles.body} gutter={ds.space.gutter} footer={footer} keyboardShouldPersistTaps="handled">
        <Stack.Screen options={{ title: t('speech.title'), ...headerCreditsOptions() }} />
        {result || complete ? <><Text accessibilityLiveRegion="polite">{t('speech.accepted')}</Text>{result ? <CreateResult api={api} batch={result} catalog={catalog ?? []} onTerminal={settled} /> : <AuditionResults api={api} jobs={jobs} modelId={model.id} catalog={catalog ?? []} onTerminal={settled} />}
            <Button label={t('speech.adjust')} disabled={busy} onPress={resetAttempt} /></> : <>
            <PromptBox accessibilityLabel={t('speech.script')} value={script} onChangeText={editScript} maxLength={Math.max(contract.scriptLimit, script.length)}
                editable={!busy && !restored.loading} counter={t('speech.counter', { count: script.length, max: contract.scriptLimit })}
                enhanceLabel={t('speech.examples')} enhanceIcon="magicWand" enhance={lists.opener('examples')} />
            <OptionList title={t('speech.examples')} {...examples} stays>
                <View pointerEvents={busy || restored.loading ? 'none' : 'auto'} accessibilityElementsHidden={busy} importantForAccessibility={busy ? 'no-hide-descendants' : 'auto'}>
                    <View style={speechLayout.chips}>{TTS_EXAMPLES.map((example, index) => <Chip key={example.title} label={t(`speech.example.${index}`)} onPress={() => { editScript(example.text); examples.onClose(); }} />)}</View>
                    {!isQwen && <InsertBar onInsert={cue => { const next = insertCue(script, cue, contract.scriptLimit); if (next.tooLong) setError(t('speech.tooLong')); else editScript(next.script); }} />}
                </View>
            </OptionList>
            <OptionChipRow>
                {availableModels.length > 1 && <OptionChip icon="cube" setting={t('create.model')} value={model.name} {...lists.opener('model')} />}
                <OptionChip icon="microphone" setting={t('speech.voice')} value={contract.voices.find(voice => voice.id === settings.voice)?.label ?? t('speech.voice')} {...lists.opener('voice')} />
                <OptionChip icon="sliders" setting={t('create.composer.more')} {...lists.opener('more')} />
            </OptionChipRow>
            <OptionList title={t('chat.model.title')} {...modelList}>
                <OptionChoices label={t('chat.model.title')} value={modelId} disabled={busy || restored.loading} choices={availableModels.map(item => ({ value: item.id, label: item.name }))} onPick={id => {
                    modelList.onClose();
                    if (busy || restored.loading || modelId === id) return;
                    editAttempt(true); setModelId(id); setSettings(defaultSpeechSettings(id)); setVoices([]); restored.dismiss();
                }} />
            </OptionList>
            <OptionList title={t('speech.voice')} {...voiceList} stays>
                <View pointerEvents={busy || restored.loading ? 'none' : 'auto'} accessibilityElementsHidden={busy} importantForAccessibility={busy ? 'no-hide-descendants' : 'auto'}>
                    <VoicePicker key={modelId} modelId={modelId} value={settings.voice} onChange={voice => { editSettings({ ...settings, voice }); voiceList.onClose(); }} board={voices} onToggle={voice => editVoices(toggleAuditionVoice(voices, voice))} onTest={voice => { testVoice(voice); voiceList.onClose(); }} />
                    {!isQwen && <AuditionBoard voices={voices} onRemove={voice => editVoices(toggleAuditionVoice(voices, voice))} onClear={() => editVoices([])} />}
                </View>
            </OptionList>
            <OptionList title={t('create.composer.more')} {...lists.list('more')} stays>
                <View pointerEvents={busy || restored.loading ? 'none' : 'auto'} accessibilityElementsHidden={busy} importantForAccessibility={busy ? 'no-hide-descendants' : 'auto'}>
                    <SpeechControls modelId={modelId} value={settings} onChange={editSettings} />
                </View>
                {textToSpeechExample ? <Example feature={textToSpeechExample} /> : null}
                <Text variant="caption" tone="secondary">{t(boardActive ? 'speech.audition.jobsNote' : 'speech.refund')}</Text>
            </OptionList>
            <ComposerStatus messages={[
                error ? { text: error, danger: true } : null,
                validation && script.length > 0 ? { text: t(validation, { limit: contract.scriptLimit }), danger: true } : null,
                missing > 0 ? { text: plural('speech.shortfall', missing), action: <Button variant="tertiary" label={t('speech.addCredits')} onPress={() => router.push('/credits')} /> } : null,
                restored.unavailable ? { text: t('dialogue.restoreUnavailable') } : movedTo ? { text: t('handoff.retiredModel', { model: movedTo }) } : null,
            ]} />
            {jobs.length > 0 && <AuditionResults api={api} jobs={jobs} modelId={model.id} catalog={catalog ?? []} onTerminal={settled} />}
        </>}
    </SafeKeyboardFormScrollView>;
}
const sheets = themedStyles(p => ({ screen: { flex: 1, backgroundColor: p.bg }, body: { gap: ds.space.md } }));

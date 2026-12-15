import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Checkbox, Text, TextField, themedStyles, useThemedStyles } from '../../ui';
import { BeatModal } from '../BeatModal';
import { t } from '../../../lib/i18n';
import { ds } from '../../../theme';
import { AI_INSTRUMENTS, BEAT_AI_KEYS, actionEligibility, aiError, trackCapacity, placementIds } from '../../../lib/beatAi/shared';
import { buildDraft, phoneTranslator } from '../../../lib/beatAi/draft';
import { useBeatAiRequest } from '../../../lib/beatAi/useBeatAiRequest';
import type { ReceiptRequest } from '../../../lib/beatAi/request';
import type { BeatAiClient } from '../../../lib/beatAi/client';
import type { AiDoc, AudioRegion, Op, Pending, Selection, Song } from '../../../lib/beatAi/types';
import { partMark, recordName, requestName, sourceLabels } from '../../../lib/beatAi/sourceLabels';
import { promptDrafts } from '../../../lib/beatAi/drafts';
import { RequestControls } from './RequestControls';
import { ChoiceButton } from './ChoiceButton';
import { PriceInViewContext } from './usePriceInView';
import { aiConsent } from '../../../lib/aiConsentStore';
import { useConsentOnEntry } from '../../../lib/consentOnEntry';
import { consentFirst } from '../../../lib/generationSubmit';
export function BeatAiSheet({ request, client, doc, op, onClose, embedded = false, disabled = false }: { request: ReceiptRequest<Pending>; client: BeatAiClient; doc: AiDoc; op: Op; onClose(): void; embedded?: boolean; disabled?: boolean }) {
    const view = useBeatAiRequest(request), s = useThemedStyles(styles);
    const drafts = useMemo(() => promptDrafts(), []);
    const [draftReady, setDraftReady] = useState(!!view.record), [draftError, setDraftError] = useState(false);
    const [prompt, setPrompt] = useState(view.record?.prompt ?? '');
    const asking = useRef(false), [consentError, setConsentError] = useState('');
    useConsentOnEntry(aiConsent, asking, setConsentError);
    useEffect(() => {
        let live = true;
        if (!view.record) void drafts.read(request.options.owner, doc.id, op).then(value => {
            if (live && request.current()) { setPrompt(value); setDraftReady(true); }
        }, () => { if (live && request.current()) { setDraftError(true); setDraftReady(true); } });
        return () => { live = false; };
    }, [drafts, request, doc.id, op, view.record]);
    const [key, setKey] = useState(''), [instrument, setInstrument] = useState(view.record?.instrument ?? AI_INSTRUMENTS[0]);
    const [rights, setRights] = useState(false), [selectedId, setSelectedId] = useState('');
    const [partChanged, setPartChanged] = useState(false), priced = useRef('');
    const [song, setSong] = useState<Song | null>(null), [songError, setSongError] = useState(false);
    // From the tap on Price until the price itself is being fetched: the consent is read first, and that can take a while.
    const [preparing, setPreparing] = useState(false), preparingNow = useRef(false);
    const locked = disabled || !draftReady || !!view.quote || !!view.record || view.busy || preparing;
    const regions: Selection[] = doc.tracks.filter(track => track.kind === 'audio').flatMap(track => track.regions.map(r => {
        const region = r as AudioRegion; return { track, region, asset: doc.assets[region.assetId] };
    })).filter((item): item is Selection => item.asset?.source === 'song');
    // Always the part as it is in the song now, never a copy from when it was chosen.
    const selected = regions.find(item => item.region.id === selectedId) ?? null, songId = selected?.asset.ref.songId;
    const separates = op === 'stems' || op === 'targetStems', mark = selected ? partMark(op, doc, selected) : '';
    const outdated = op !== 'generate' && !!view.quote && !view.record && priced.current !== mark;
    useEffect(() => { if (outdated && !view.busy) { request.reset(); setPartChanged(true); } }, [outdated, view.busy, request]);
    useEffect(() => {
        let live = true; setSong(null); setSongError(false); setRights(false);
        if (songId) void client.song(songId).then(value => { if (live && request.current()) setSong(value); }, () => { if (live && request.current()) setSongError(true); });
        return () => { live = false; };
    }, [selectedId, songId, client, request]);
    const labels = sourceLabels(regions), promptNeeded = ['generate', 'extend', 'replace'].includes(op);
    let reason = '';
    if (!view.record) {
        if (op !== 'generate' && !regions.length) reason = t('beatAi.needsSong');
        else if (op !== 'generate' && !selected) reason = t(separates ? 'beatAi.chooseSong' : 'beatAi.chooseSource');
        else if (op === 'generate') reason = trackCapacity(doc, phoneTranslator);
        else if (selected) reason = songError ? t('beatAi.error') : actionEligibility(op, doc, selected.region, selected.asset, song, {}, phoneTranslator);
        if (!reason && promptNeeded && (!prompt.trim() || prompt.trim().length > 400)) reason = t('beatAi.promptError');
        if (!reason && op !== 'generate' && !rights) reason = t('beatAi.rights');
    }
    let built: ReturnType<typeof buildDraft> | undefined;
    if (!reason && !view.record) {
        try { built = buildDraft(doc, op, prompt, key, instrument, rights, selected, song); }
        catch (error) { reason = aiError(error, op, phoneTranslator); }
    }
    const keyLabel = (value: string) => value ? t(value.endsWith('Major') ? 'beatAi.major' : 'beatAi.minor', { note: value.split(' ')[0] }) : t('beatAi.auto');
    // What the form and the song ask for now. The song can change outside this form, and a closed form asks for nothing.
    const asked = built ? JSON.stringify(built) : '', latest = useRef({ asked: '', mark: '' });
    useLayoutEffect(() => { latest.current = { asked, mark }; return () => { latest.current = { asked: '', mark: '' }; }; }, [asked, mark]);
    const price = () => {
        const captured = built, capturedAsked = asked, capturedMark = mark;
        if (!captured || preparingNow.current) return;
        preparingNow.current = true; askedPrice.current = true; setPreparing(true);
        setPartChanged(false);
        void consentFirst(aiConsent, asking, setConsentError).then(agreed => {
            if (!agreed || !request.current()) return;
            setConsentError('');
            // A price is only good for what is shown. After a change the person asks for a new one.
            if (latest.current.asked !== capturedAsked) { if (op !== 'generate' && latest.current.mark !== capturedMark) setPartChanged(true); return; }
            priced.current = capturedMark;
            return request.price(() => client.quote(op, captured.draft.source?.songId, captured.body), (quote, id) => {
            const key = `beat-ai.${id}`;
            return { ...captured.draft, owner: request.options.owner, beatId: doc.id, key, quoteId: quote.quote_id, quote, state: 'pending', createdAt: Date.now(), placementIds: placementIds(key) };
            });
        }).finally(() => { preparingNow.current = false; setPreparing(false); });
    };
    // Bring the price area into view while the price is fetched, and again for the card or the message that comes instead.
    const inView = useContext(PriceInViewContext), askedPrice = useRef(false);
    const answered = !!view.quote || !!view.error || partChanged || !!consentError;
    useEffect(() => () => { inView?.stop(); inView?.place(null); }, [inView]);
    useEffect(() => { if (view.pricing) inView?.show(); }, [view.pricing, inView]);
    useEffect(() => {
        if (preparing || !askedPrice.current) return;
        askedPrice.current = false;
        if (answered && request.current()) inView?.show(); else inView?.stop();
    }, [preparing, answered, request, inView]);
    const sourceHeading = t(separates ? 'beatAi.chooseSong' : 'beatAi.chooseSource'), rightsText = t(separates ? 'beatAi.rightsSeparate' : 'beatAi.rights');
    const content = <>
        {!view.record ? <>
            {promptNeeded ? <TextField label={embedded ? undefined : t('beatAi.prompt')}
                accessibilityLabel={t('beatAi.prompt')} placeholder={embedded ? t('beatAi.prompt') : undefined}
                value={prompt} editable={!locked} maxLength={400} multiline={!embedded} returnKeyType={embedded ? 'send' : undefined}
                onSubmitEditing={embedded ? price : undefined}
                trailing={embedded && !view.quote ? <Button testID="music-ai-submit" size="sm" variant="tertiary" tone="accent"
                    icon="arrowRight" iconOnly label={t('beatAi.price')} loading={view.pricing || preparing} disabled={locked || view.offline || !!reason || !built} onPress={price} /> : null}
                onChangeText={value => { setPrompt(value); request.reset(); void drafts.write(request.options.owner, doc.id, op, value, request.current).catch(() => { if (request.current()) setDraftError(true); }); }} /> : null}
            {op === 'generate' ? <><Text variant="footnote" tone="secondary">{t('beatAi.key')}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.options}>{['', ...BEAT_AI_KEYS].map(value => <Button key={value || 'auto'} size="sm" variant={key === value ? 'secondary' : 'tertiary'} disabled={locked} label={keyLabel(value)} accessibilityLabel={t('beatAi.keyValue', { key: keyLabel(value) })} onPress={() => setKey(value)} />)}</ScrollView></> : null}
            {op !== 'generate' && regions.length ? <><Text>{sourceHeading}</Text>{regions.map((item, index) => <ChoiceButton key={item.region.id} disabled={locked} label={labels[index]} selected={selectedId === item.region.id} onPress={() => { setSelectedId(item.region.id); setPartChanged(false); }} />)}
                <Checkbox checked={rights} disabled={locked} accessibilityLabel={rightsText} onChange={setRights}><Text>{rightsText}</Text></Checkbox></> : null}
            {op === 'targetStems' && regions.length ? <><Text>{t('beatAi.instrument')}</Text><View style={s.instruments}>{AI_INSTRUMENTS.map(value => <ChoiceButton key={value} compact disabled={locked} selected={instrument === value} label={t(`musicTargetStems.instrument.${value}`)} onPress={() => setInstrument(value)} />)}</View></> : null}
            {/* These two always work on the whole recording, so a cycle length here would be wrong. */}
            {separates ? null : <Text variant="footnote" tone="secondary">{t('beatAi.cycle', { bars: (doc.cycle.end - doc.cycle.start) / 3840, seconds: ((doc.cycle.end - doc.cycle.start) * 60 / doc.tempo.bpm / 960).toFixed(1) })}</Text>}
            {partChanged ? <Text accessibilityRole="alert">{t('beatAi.partChanged')}</Text> : null}
            {reason && reason !== sourceHeading ? <Text accessibilityLiveRegion="polite">{reason}</Text> : null}
            {/* Inline, the price button sits in the text field. Actions without a text field need their own. */}
            {(!embedded || !promptNeeded) && !view.quote ? <Button testID="music-ai-price" label={t('beatAi.price')} loading={view.pricing || preparing} disabled={locked || view.offline || !!reason || !built} onPress={price} /> : null}
        </> : <Text>{recordName(view.record)}</Text>}
        {draftError ? <Text>{t('beatAi.error')}</Text> : null}
        <View testID="music-ai-price-area" style={embedded ? s.priceArea : s.priceAreaSheet} onLayout={event => inView?.place(event.nativeEvent.layout.y)}>
        {consentError ? <Text accessibilityRole="alert">{consentError}</Text> : null}
        <RequestControls request={request} view={view} elapsed={view.elapsed} offline={view.offline} disabled={disabled || outdated}
            subject={selected && !view.record ? requestName(op, labels[regions.indexOf(selected)], instrument) : undefined} />
        </View>
        {!embedded ? <Button label={t('beatAi.close')} disabled={view.busy} onPress={onClose} /> : null}
    </>;
    return embedded ? <View testID={`music-ai-${op}-composer`} style={s.composer}>{content}</View>
        : <BeatModal title={t(`beatAi.${op}`)} onClose={onClose}>{content}</BeatModal>;
}
const styles = themedStyles(p => ({
    composer: { gap: ds.space.xs, borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle,
        backgroundColor: p.bgElevated1, padding: ds.space.sm },
    // The same distances as the form around it.
    priceArea: { gap: ds.space.xs }, priceAreaSheet: { gap: ds.space.lg },
    instruments: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.xs },
    options: { flexDirection: 'row', gap: ds.space.xs, paddingRight: ds.space.sm },
}));

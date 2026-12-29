'use client';
import { usePaidPress } from '../HardPaywallFlag';
import { Icon } from '../Icon';
import { helperCopy } from '../../../../lib/i18n/helperCopy.mjs';
import { useI18n } from '../../../../components/I18nProvider';
import { useCallback, useEffect, useRef, useState } from 'react';
import { tOr, pluralKey } from '../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { GenerationSourceControls } from './GenerationSourceControls';
import { generationFileProblem,generationFileType,uploadGenerationSources } from '../../_lib/editorGenerationUploads.mjs';
import { AudioStemResult } from './AudioStemResult';
import { isDemucsModel } from '../../../../lib/audioStems.mjs';
import { attachAccept, planAttachments } from '../../../../lib/createAttach.mjs';
import { prepareUpload, prepareUploads, needsConversion, UploadConvertError } from '../../_lib/uploadConvert.mjs';
import { Button } from '../Button';
import { LibraryPicker } from '../LibraryPicker';
import { useCatalog } from '../../_lib/useCatalog';
import { useStudioJobs } from '../../_lib/useStudioJobs';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged } from '../../_lib/gateway';
import { getSession, onSessionChange } from '../../../lib/authClient';
import { pushJobHistory } from '../../_lib/jobHistory';
import { loadLibraryBlob } from '../../_lib/editorLibrary.mjs';
import { libraryMediaId } from '../../_lib/editorMedia.mjs';
import { generationInputs, generationQuote, generationSources, generationModelsForMode, generationAvatarSupported, generationSourceLabel, generationPromptHelpDiagnostic as generationPromptHelp, generationMovementPrompt, CAMERA_MOVEMENTS, MOVEMENT_PACES } from '../../_lib/editorGeneration.mjs';
import { generationSlotKind, generationMimeTypes, sourceList, publicSlotMax, editSlotSource, moveSlotSource } from '../../../../lib/generationSourceSlots.mjs';
import { PromptCount, PromptOver, promptUse } from '../PromptCount';
export function GenerationPanel({ disabled, onIngest,voiceover=false,avatar=false, onBalance, intentRequest = null }) {
  const guard = usePaidPress();
  const { t, locale } = useI18n();
    const number = value => locale === 'en' ? value : Number(value).toLocaleString(localeTag(locale));
    const credits = count => t(pluralKey(t, locale, 'app.editor.generation.credits', Number(count)), { count: count == null ? '—' : number(count) });
    const appliedIntent = useRef(null), dismissedIntent = useRef(null), blockedIntent = useRef(null);
    const [generationType,setGenerationType] = useState('media'), [movement,setMovement] = useState('push-in'), [pace,setPace] = useState('gentle');
    const mode = avatar ? 'avatar' : voiceover ? (generationType==='separation'?'separation':'voiceover') : generationType, isMovement = mode === 'movement', isSeparation = mode === 'separation', catalog = useCatalog(), models = generationModelsForMode(catalog.models,mode);
    const [modelId, setModelId] = useState(''), [prompt, setPrompt] = useState(''), [duration, setDuration] = useState(5), [aspect, setAspect] = useState('16:9'), [voice, setVoice] = useState('');
    const [sources, setSources] = useState({}), [libraryFor, setLibraryFor] = useState(null), [sending, setSending] = useState(false), [error, setError] = useState(''), [balance, setBalance] = useState(null), [freeLeft, setFreeLeft] = useState({}), [adding, setAdding] = useState(false),[uploading,setUploading]=useState(null);
    const pending = useRef(null), sent = useRef(false), alive = useRef(true),uploadController=useRef(null);
    const { jobs, generating, startJobs, clearJobs } = useStudioJobs({ onUnreachable: () => setError(t("app.editor.generation.statusUnavailable")) });
    // Device files that are converting (HEIC, AVIF, GIF, MOV, WebM), by slot or '*' for the paperclip; generation waits for them.
    const [convertingSlots,setConvertingSlots] = useState({}), convertSeq = useRef({}), converting = Object.values(convertingSlots).some(Boolean);
    const [intentBlocked, setIntentBlocked] = useState(null), [intentChoice, setIntentChoice] = useState(null);
    const model = models.find(m => m.id === modelId) || models[0], media = model?.media || {}, sourceDriven = generationAvatarSupported(model), promptHelp = generationPromptHelp(model), selectedDuration = model?.durations.includes(duration) ? duration : model?.durations[0] || 5, selectedAspect = model?.aspects?.includes(aspect) ? aspect : model?.aspects?.[0] || '16:9', quote = generationQuote(model, selectedDuration), free = (freeLeft[model?.id] || 0) > 0, locked = disabled || sending || generating || adding || converting;
    const { used, max, over: promptTooLong } = promptUse(prompt, model);
    const movementPrompt = isMovement ? generationMovementPrompt(model,{prompt,movement,pace}) : null;
    function dismissWaitingIntent() {
        dismissedIntent.current = intentRequest?.id;
        blockedIntent.current = null;
        setIntentBlocked(null); setIntentChoice(null);
    }
    useEffect(() => {
        if (!intentRequest || appliedIntent.current === intentRequest.id || dismissedIntent.current === intentRequest.id) return;
        // A prompt is never an instruction to replace an existing draft. Requests
        // received while blocked are discarded on unlock, not replayed later.
        const blocked = locked ? 'busy' : pending.current ? 'unconfirmed' : null;
        if (blocked) blockedIntent.current = intentRequest.id;
        let current = true;
        queueMicrotask(() => {
            if (!current || dismissedIntent.current === intentRequest.id) return;
            setIntentBlocked(blocked);
            if (blocked) {
                setIntentChoice(null);
            } else if (blockedIntent.current === intentRequest.id) {
                dismissedIntent.current = intentRequest.id;
                blockedIntent.current = null;
                setIntentChoice(null);
            } else setIntentChoice(catalog.live ? intentRequest : null);
        });
        return () => { current = false; };
    });
    function useIntentPrompt() {
        if (locked || pending.current || !catalog.live || !intentChoice || intentChoice.id !== intentRequest?.id) return;
        appliedIntent.current = intentChoice.id;
        setPrompt(intentChoice.prompt); setGenerationType('media');
        if (intentChoice.intent === 'generate_video') {
            const video = generationModelsForMode(catalog.models, 'media').find(item => item.kind === 'video');
            if (video) setModelId(video.id);
        } else setModelId('');
        setIntentChoice(null); setIntentBlocked(null);
    }
    // A new model or a new account drops every conversion still running, so a file
    // picked for one cannot land in the other's form.
    function dropConversions() { for (const key of Object.keys(convertSeq.current)) convertSeq.current[key] += 1; setConvertingSlots({}); }
    function changeMode(next) { dismissWaitingIntent(); dropConversions(); setGenerationType(next); setModelId(''); setSources({}); setLibraryFor(null);  setError(''); }
    const loadBalance = useCallback(() => {
        const owner = getSession()?.user?.id; if (!owner) return;
        Promise.all([gatewayFetch('/balance'), gatewayFetch('/free-allowance').catch(() => null)]).then(([balance, allowance]) => {
            if (alive.current && getSession()?.user?.id === owner) { setBalance(balance.balance); onBalance?.({ actor: owner, balance: balance.balance }); setFreeLeft(allowance?.enabled ? allowance.left || {} : {}); }
        }, () => { if (alive.current && getSession()?.user?.id === owner) { setBalance(null); onBalance?.({ actor: owner, balance: null }); } });
    }, [onBalance]);
    useEffect(() => { alive.current = true; loadBalance(); const off = onSessionChange(() => { dropConversions(); uploadController.current?.abort();clearJobs(); pending.current = null; setSources({}); setLibraryFor(null); setError(''); setPrompt(''); setVoice(''); setMovement('push-in'); setPace('gentle');  setFreeLeft({}); setBalance(null); onBalance?.(null); loadBalance(); }); window.addEventListener('veyrnox:balance-changed', loadBalance); return () => { alive.current = false; uploadController.current?.abort();off(); window.removeEventListener('veyrnox:balance-changed', loadBalance); }; }, [clearJobs, loadBalance, onBalance]);
    function pick(slot, asset) { dismissWaitingIntent(); setSources(previous => editSlotSource(previous, slot, { assetId: asset.id, previewUrl: asset.url, label: asset.label, mimeType: asset.mimeType }, undefined, publicSlotMax(media[slot])));  setError(''); }
    function pickFile(slot,file,index) { const problem=generationFileProblem(slot,file);if(problem){setError(problem);return;}setSources(previous=>editSlotSource(previous,slot,{file,localId:crypto.randomUUID(),mimeType:generationFileType(file),label:file.name},index,publicSlotMax(media[slot])));setError(''); }
    useEffect(() => { dropConversions(); return dropConversions; }, [model?.id]);
    const latest = useRef(null);
    useEffect(() => { latest.current = { models, model, pickFile }; });
    const nextSeq = key => (convertSeq.current[key] = (convertSeq.current[key] || 0) + 1);
    const convertMessage = error => t(`app.create.convert.${error instanceof UploadConvertError ? error.code : 'image_unreadable'}`);
    // A newer pick for the slot, or clearing it, drops a conversion still running for it.
    async function pickDeviceFile(slot,file,index) {
        dismissWaitingIntent();
        const seq = nextSeq(slot);
        if (needsConversion(file)) setConvertingSlots(previous => ({ ...previous, [slot]: true }));
        let ready = null;
        try { ready = await prepareUpload(file); }
        catch (error) { if (convertSeq.current[slot] === seq) setError(convertMessage(error)); }
        finally { if (convertSeq.current[slot] === seq) setConvertingSlots(previous => ({ ...previous, [slot]: false })); }
        if (ready && convertSeq.current[slot] === seq && latest.current.model?.media?.[slot]) latest.current.pickFile(slot, ready, index);
    }
    function clearSlot(slot,index) { dismissWaitingIntent(); nextSeq(slot); setConvertingSlots(previous => ({ ...previous, [slot]: false })); setSources(previous=>editSlotSource(previous,slot,null,index));  }
    // The paperclip: the files' types pick the slots, and the model follows the files.
    async function attachFromDevice(fileList) {
        const seq = nextSeq('*');
        const picked = Array.from(fileList || []);
        if (picked.some(needsConversion)) setConvertingSlots(previous => ({ ...previous, '*': true }));
        let prepared;
        try { prepared = await prepareUploads(picked); } finally { if (convertSeq.current['*'] === seq) setConvertingSlots(previous => ({ ...previous, '*': false })); }
        if (convertSeq.current['*'] !== seq) return;
        const { models, model, pickFile } = latest.current;
        const plan = planAttachments(models, model, prepared.files);
        if (!plan) { setError(prepared.failed.length ? t(`app.create.convert.${prepared.failed[0].code}`) : t('app.create.attach.unsupported')); return; }
        dropConversions(); setModelId(plan.model.id); setSources({}); 
        const positions = {}; for (const { slot, file } of plan.assignments) pickFile(slot, file, (positions[slot] = (positions[slot] || 0) + 1) - 1);
        // The model followed the files: say so, as Create and chat do, instead of changing it silently.
        const notice = [plan.model.id !== model?.id && t('app.create.attach.switched', { name: plan.model.name }), plan.unused.length && t('app.create.attach.unused', { count: number(plan.unused.length) })].filter(Boolean).join(' ');
        if (notice) setError(notice);
    }
    async function generate() {
        if (sent.current || locked || promptTooLong || !catalog.live || !model || quote === null) return;
        if (!getSession()) { window.dispatchEvent(new CustomEvent('veyrnox:auth-required')); return; }
        if (movementPrompt?.error) { setError(movementPrompt.error); return; }
        const prepared = generationInputs(model, { prompt: isMovement ? movementPrompt.prompt : prompt, duration: selectedDuration, aspect: selectedAspect, voice }); if (prepared.error) { setError(prepared.error); return; }
        const preparedSources = generationSources(model, sources, true); if (preparedSources.error) { setError(preparedSources.error); return; }
        const active = preparedSources.assets, uploads=preparedSources.uploads||[];
        if (balance == null || (!free && quote > balance)) { setError(balance == null ? t("app.editor.generation.refreshFirst") : t("app.editor.generation.moreCredits")); return; }
        const owner = getSession()?.user?.id; if (!owner) { setError(t("app.editor.generation.signIn")); return; } sent.current = true; setSending(true); setError('');
        const signature = JSON.stringify({ model: model.id, inputs: prepared.inputs, references: preparedSources.references });
        try {
            if (pending.current?.signature !== signature) pending.current = { signature, key: makeIdempotencyKey(), body: null,uploads:new Map() };
            const attempt=pending.current;
            if (!attempt.body) {
                const controller=new AbortController();uploadController.current=controller;
                const keys=await uploadGenerationSources(uploads,{request:gatewayFetch,signal:controller.signal,current:()=>alive.current&&getSession()?.user?.id===owner,keys:attempt.uploads,onProgress:setUploading});
                setUploading(null);uploadController.current=null;
                attempt.body={model_id:model.id,max_charge_credits:free?0:quote,idempotency_key:attempt.key,inputs:prepared.inputs,references:preparedSources.references.map(ref=>ref.origin==='asset'?ref:{slot:ref.slot,origin:'upload',key:keys[uploads.findIndex(u=>u.slot===ref.slot&&u.localId===ref.localId)].key}),...(active.length||keys.length?{consent:true}:{})};
            }
            if (getSession()?.user?.id !== owner) throw new Error(t("app.editor.generation.accountChanged"));
            const recovering = attempt.sent === true; attempt.sent = true;
            const r = await gatewayFetch('/generations', { method: 'POST', body: JSON.stringify(pending.current.body) }); const credits = r.free_allowance ? 0 : quote;
            if (!alive.current || getSession()?.user?.id !== owner) return;
            pushJobHistory({ idempotent: r.idempotent, recovering, job_id: r.job_id, model_id: model.id, credits, name: (prompt || model.name).slice(0, 40) }); pending.current = null;
            if (alive.current) { startJobs({ job_id: r.job_id, state: 'queued', model_id: model.id, credits }); if (r.balance_after != null) { setBalance(r.balance_after); onBalance?.({ actor: owner, balance: r.balance_after }); } } notifyBalanceChanged();
        } catch (e) { if (alive.current&&getSession()?.user?.id===owner && e.code === 'price_changed') {
            pending.current = null; catalog.reload(); loadBalance(); setError(t('app.create.error.price_changed'));
        } else if (alive.current&&getSession()?.user?.id===owner) setError(e.name==='AbortError'?t("app.editor.generation.uploadCancelled"):e.code === 'account_paused' ? t("app.editor.generation.paused") : e.status === 429 ? t("app.editor.generation.rateLimit") : t("app.editor.generation.unconfirmed")); }
        finally { sent.current = false;uploadController.current=null; if (alive.current) {setSending(false);setUploading(null);} }
    }
    async function addResult(job) { const owner = getSession()?.user?.id; if (!owner) return; setAdding(true); try { const { blob } = await loadLibraryBlob(gatewayFetch, job.job_id); if (!alive.current || getSession()?.user?.id !== owner) return; await onIngest(blob, t('app.editor.generation.result', { name: models.find(m => m.id === job.model_id)?.name || t('app.editor.generation.generated') }), libraryMediaId(job.job_id)); } catch (e) { setError(e.message || t("app.editor.generation.addFailed")); } finally { if (alive.current) setAdding(false); } }
    const field = 'w-full rounded border border-vx-border bg-vx-base p-2 text-xs';
    const createLabel = !catalog.live
        ? (isSeparation ? t('app.editor.generation.separateAudio') : isMovement ? t('app.b90.create') : t('label.Generate'))
        : (isMovement || isSeparation) && !free && quote > 0
            ? `${t('app.b90.create')} · ${credits(quote)}`
            : isMovement ? t('app.b90.create') : isSeparation ? t('app.editor.generation.separateAudio')
            : !free && quote > 0 ? t('app.create.confirmPrice', { credits: number(quote) }) : t('label.Generate');
    const movementControls = isMovement && <div className="space-y-2">
        <p className="text-xs text-vx-fg-muted">{t("app.editor.generation.movementIntro")}</p>
        <label className="block text-xs">{t("app.editor.generation.camera")}<select aria-label={t("app.editor.generation.camera")} className={field} value={movement} onChange={e=>setMovement(e.target.value)}>{CAMERA_MOVEMENTS.map(item=><option key={item.id} value={item.id}>{tOr(t, `app.editor.generation.movement.${item.id}`, item.label)}</option>)}</select></label>
        <label className="block text-xs">{t("app.editor.generation.pace")}<select aria-label={t("app.editor.generation.pace")} className={field} value={pace} onChange={e=>setPace(e.target.value)}>{MOVEMENT_PACES.map(item=><option key={item.id} value={item.id}>{tOr(t, `app.editor.generation.pace.${item.id}`, item.label)}</option>)}</select></label>
        {movementPrompt?.prompt && <label className="block text-xs">{t("app.editor.generation.direction")}<textarea aria-label={t("app.editor.generation.direction")} className={field} value={movementPrompt.prompt} readOnly rows={5} /></label>}
        {prompt.trim() && movementPrompt?.error && <p role="alert" className="text-xs">{helperCopy(t, locale, movementPrompt.error)}</p>}
    </div>;
    return <section data-testid="editor-generation" aria-label={avatar?t("app.editor.generation.generateAvatar"):isSeparation?t("tools.t.audio-separation.label"):voiceover?t("app.editor.generation.generateVoiceover"):isMovement?t("app.editor.generation.generateCamera"):t("app.editor.generation.generateMedia")} className="space-y-3"><h2 className="text-sm font-bold">{avatar?t("app.editor.generation.avatarTitle"):isSeparation?t("app.editor.generation.stemsTitle"):voiceover?t("app.editor.generation.voiceoverTitle"):isMovement?t("app.editor.generation.cameraTitle"):t("app.editor.generation.generateMedia")}</h2>{!catalog.live && <p role="status" className="text-xs">{t("app.editor.generation.pricingUnavailable")}</p>}{voiceover&&!isSeparation&&<p className="text-xs text-vx-fg-muted">{t("app.editor.generation.voiceoverIntro")}</p>}{avatar&&<p className="text-xs text-vx-fg-muted">{t("app.editor.generation.avatarIntro")}</p>}{(voiceover||avatar)&&catalog.live&&!models.length&&<p role="status" className="text-xs">{t('app.editor.generation.noModel', { kind: avatar?t('app.editor.generation.kind.avatar'):isSeparation?t('app.editor.generation.kind.separation'):t('app.editor.generation.kind.speech') })}</p>}{intentBlocked && <p role="status" className="text-xs">{intentBlocked === 'busy' ? t('app.editor.simple.intentBusy') : t('app.editor.simple.intentUnconfirmed')}</p>}{intentChoice && <div className="space-y-2 rounded-xl border border-vx-border p-3"><p className="break-words text-xs">{intentChoice.prompt}</p><Button type="button" className="min-h-11" disabled={locked} onClick={useIntentPrompt}>{t('app.editor.simple.usePrompt')}</Button></div>}<fieldset disabled={locked} onChange={dismissWaitingIntent} className="space-y-2">{voiceover&&<label className="block text-xs">{t("app.editor.generation.audioTool")}<select aria-label={t("app.editor.generation.audioToolLabel")} className={field} value={isSeparation?'separation':'voiceover'} onChange={e=>changeMode(e.target.value)}><option value="voiceover">{t("app.editor.generation.generateVoiceover")}</option><option value="separation">{t("tools.t.audio-separation.label")}</option></select></label>}{isSeparation&&<p className="text-xs text-vx-fg-muted">{t("app.editor.generation.separationPolicy")}</p>}{!avatar&&!voiceover&&<label className="block text-xs">{t("app.editor.generation.type")}<select data-testid="editor-generation-type" aria-label={t("app.editor.generation.type")} className={field} value={generationType} onChange={e=>changeMode(e.target.value)}><option value="media">{t("app.editor.generation.media")}</option><option value="movement">{t("app.editor.generation.cameraTitle")}</option></select></label>}{isMovement&&catalog.live&&!models.length&&<p role="status" className="text-xs">{t("app.editor.generation.noVideoModel")}</p>}<select aria-label={avatar?t("app.editor.generation.avatarModel"):t("app.create.generationModel")} className={field} value={model?.id || ''} onChange={e => { const next = models.find(m => m.id === e.target.value);if(!next)return; dropConversions(); setModelId(next.id); setDuration(next.durations[0] || 5); setAspect(next.aspects?.[0] || '16:9'); setSources({}); setLibraryFor(null); setError('');  }}>{models.map(m => <option key={m.id} value={m.id}>{m.name} · {m.isSpeech?t("app.editor.generation.kind.speech"):tOr(t, `public.library.${m.kind}`, m.kind)}</option>)}</select>{model?.takesPrompt&&<><textarea aria-describedby="editor-prompt-count" aria-invalid={promptTooLong} aria-label={avatar?t("app.editor.generation.avatarDirection"):isMovement?t("app.editor.generation.scene"):t("app.editor.generation.prompt")} placeholder={avatar?t("app.editor.generation.avatarPlaceholder"):isMovement?t("app.editor.generation.scenePlaceholder"):model?.isSpeech?t("app.editor.generation.speechPlaceholder"):t("app.editor.generation.mediaPlaceholder")} className={field} rows={4} value={prompt} onChange={e => { dismissWaitingIntent(); setPrompt(e.target.value); }} /><PromptCount id="editor-prompt-count" t={t} locale={locale} used={used} max={max} className="text-end" /><PromptOver t={t} locale={locale} used={used} max={max} className="text-xs" /></>}{movementControls}{promptHelp&&<p className="text-xs text-vx-fg-muted">{helperCopy(t, locale, promptHelp)}</p>}{model?.kind === 'video' && !sourceDriven && <select aria-label={t("app.editor.generation.duration")} className={field} value={selectedDuration} onChange={e => setDuration(Number(e.target.value))}>{model.durations.map(n => <option key={n} value={n}>{t('app.editor.generation.seconds', { count: number(n) })}</option>)}</select>}{model?.aspects?.length > 0 && <select aria-label={t("app.editor.generation.shape")} className={field} value={selectedAspect} onChange={e => setAspect(e.target.value)}>{model.aspects.map(a => <option key={a}>{a}</option>)}</select>}{model?.takesVoice && <textarea aria-label={t("app.editor.generation.voiceDescription")} className={field} rows={2} maxLength={500} value={voice} onChange={e => setVoice(e.target.value)} placeholder={t("app.editor.generation.voicePlaceholder")} />}
    {mode === 'media' && model && <div className="space-y-1 text-xs"><label className="block cursor-pointer underline"><Icon name="paperclip" size={16} className="me-1.5 inline align-[-2px]" />{t('app.create.attach.button')}<input data-testid="editor-generation-attach" type="file" multiple accept={attachAccept()} disabled={converting} className="sr-only" onChange={e=>{attachFromDevice(e.target.files);e.target.value='';}} /></label><p className="text-vx-fg-muted">{t('app.create.attach.hint')}</p></div>}
    <GenerationSourceControls model={model} sources={sources} converting={convertingSlots} onFile={pickDeviceFile} onLibrary={setLibraryFor} onReorder={(slot,from,to)=>{dismissWaitingIntent();setSources(previous=>moveSlotSource(previous,slot,from,to));}} onClear={clearSlot}/>{Object.values(sources).flatMap(sourceList).some(source=>source.file)&&<p className="text-xs text-vx-fg-muted">{t("app.editor.generation.devicePolicy")}</p>}
    {catalog.live && <p role="status" className="text-xs">{free ? t("app.editor.generation.free") : credits(quote)}{t('app.editor.generation.balance', { balance: balance == null ? t('app.editor.generation.unavailable') : number(balance) })}</p>}<Button size="sm" disabled={!catalog.live || !model || quote === null || promptTooLong || (model.takesPrompt && !prompt.trim()) || !!movementPrompt?.error} onClick={guard({ kind: model?.kind, balance, price: free ? 0 : quote }, generate)}>{sending ? uploading?t('app.editor.generation.uploading', { index: number(uploading.index), total: number(uploading.total) }):t("cinema.creatorApplication.submitting") : createLabel}</Button><Button size="sm" variant="ghost" onClick={loadBalance}>{t("app.editor.generation.refreshBalance")}</Button></fieldset>
    {uploading&&<Button size="sm" onClick={()=>uploadController.current?.abort()}>{t("app.editor.generation.cancelUpload")}</Button>}{error && <p role="alert" className="text-xs">{helperCopy(t, locale, error)}</p>}{jobs.map(job => <div key={job.job_id} className="space-y-2 rounded border border-vx-border p-2 text-xs"><p role="status">{tOr(t, `app.library.tab.${job.state}`, job.state)} · {credits(job.credits)}</p>{job.state === 'succeeded' && isDemucsModel(job.model_id) && <AudioStemResult job={job} disabled={disabled} onIngest={onIngest} onError={setError} />}{job.state === 'succeeded' && !isDemucsModel(job.model_id) && <Button size="sm" disabled={adding || disabled} onClick={() => addResult(job)}>{t("app.editor.generation.addResult")}</Button>}{job.state === 'failed' && <p>{t("app.editor.generation.failedPolicy")}</p>}</div>)}{libraryFor && <LibraryPicker kind={generationSlotKind(libraryFor)} sourceLabel={generationSourceLabel(model,libraryFor)} mimeTypes={generationMimeTypes(generationSlotKind(libraryFor))} onClose={() => setLibraryFor(null)} onPick={asset => { pick(libraryFor, asset); setLibraryFor(null); }} />}<p className="text-[10px] text-vx-fg-muted">{t("app.editor.generation.closingHelp")}</p></section>;
}

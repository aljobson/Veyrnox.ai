'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { listSocialUploads, uploadSocialFile, removeSocialUpload } from '../../../lib/socialUploadsClient.js';
import { checkSocialUpload, SOCIAL_UPLOAD_TYPES } from '../../../../lib/social/uploadPolicy.js';
import { ConfirmDialog } from '../../_components/ConfirmDialog.js';
import { toggleMedia } from '../../../../lib/social/carouselSelection.js';
import { Icon } from '../../_components/Icon.js';
import { needsConversion, prepareUpload, UploadConvertError } from '../../_lib/uploadConvert.mjs';
import { fileMediaType } from '../../../../lib/uploadInputTypes.mjs';

const button = 'vx-press inline-flex min-h-11 items-center rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent';
const primaryButton = `${button} border-vx-accent bg-vx-accent text-vx-accent-ink hover:border-vx-accent`;
const transferSteps = [
    { id: 'reserving', labelKey: 'app.publish.uploads.transfer.reserve' },
    { id: 'uploading', labelKey: 'app.publish.uploads.transfer.upload' },
    { id: 'checking', labelKey: 'app.publish.uploads.transfer.check' },
];
// What an iPhone saves. No network takes these, so the browser turns them into JPEG and MP4 first.
const IPHONE_TYPES = ['image/heic', 'image/heif', 'video/quicktime'];
const accept = [...SOCIAL_UPLOAD_TYPES, ...IPHONE_TYPES, '.heic', '.heif', '.mov'].join(',');
const errorCopy = (translate, code) => tOr(translate, `app.publish.uploads.error.${code}`, translate('app.publish.uploads.failed'));

function transferStatus(translate, transfer) {
    if (transfer.phase === 'failed') {
        if (transfer.failedAt === 'reserving') return translate('app.publish.uploads.transfer.failedReserve');
        if (transfer.failedAt === 'checking') return translate('app.publish.uploads.transfer.failedCheck');
        return translate('app.publish.uploads.transfer.failedUpload');
    }
    if (transfer.phase === 'reserving') return translate('app.publish.uploads.transfer.reserving');
    if (transfer.phase === 'uploading') return translate('app.publish.uploads.transfer.uploading');
    if (transfer.phase === 'checking') return translate('app.publish.uploads.transfer.checking');
    return translate('app.publish.uploads.transfer.local');
}

function uploadActionLabel(translate, transfer, busy) {
    if (!busy) return translate(transfer.phase === 'failed' ? 'app.publish.uploads.transfer.retry' : 'app.publish.uploads.transfer.start');
    if (transfer.phase === 'reserving') return translate('app.publish.uploads.transfer.reservingAction');
    if (transfer.phase === 'checking') return translate('app.publish.uploads.transfer.checkingAction');
    return translate('app.publish.uploads.transfer.uploadingAction');
}

export default function DeviceUploads({ selected = [], max = 1, onSelect, onBusyChange, list = listSocialUploads, upload = uploadSocialFile, remove = removeSocialUpload }) {
    const { t, locale } = useI18n();
    const [files, setFiles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [transfer, setTransfer] = useState(null);
    const [consent, setConsent] = useState(false);
    const [converting, setConverting] = useState(false);
    const [removing, setRemoving] = useState(null);
    const [confirmRemove, setConfirmRemove] = useState(null);
    const [focusReadyId, setFocusReadyId] = useState('');
    const [restoreUploadFocus, setRestoreUploadFocus] = useState(false);
    const helpId = useId();
    const input = useRef(null);
    const controller = useRef(null);
    const mounted = useRef(false);
    const readyFocus = useRef(null);
    const uploadAction = useRef(null);

    useEffect(() => {
        let live = true;
        list().then((result) => { if (live) setFiles(result.uploads || []); })
            .catch(() => { if (live) setError(t('app.publish.uploads.loadFailed')); })
            .finally(() => { if (live) setLoading(false); });
        return () => { live = false; controller.current?.abort(); };
    }, [list, t]);

    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

    useEffect(() => {
        if (focusReadyId && readyFocus.current) {
            readyFocus.current.focus();
            setFocusReadyId('');
            return;
        }
        if (restoreUploadFocus && uploadAction.current) {
            uploadAction.current.focus();
            setRestoreUploadFocus(false);
        }
    }, [files, focusReadyId, restoreUploadFocus, transfer]);

    async function chooseFile(event) {
        const picked = event.target.files?.[0];
        event.target.value = '';
        if (!picked || controller.current || converting) return;
        setError('');
        setNotice('');
        if (![...SOCIAL_UPLOAD_TYPES, ...IPHONE_TYPES].includes(fileMediaType(picked))) { refuse(errorCopy(t, 'upload_type_not_allowed')); return; }
        let file;
        try {
            if (needsConversion(picked)) setConverting(true);
            file = await prepareUpload(picked);
        } catch (err) {
            if (mounted.current) refuse(t(`app.create.convert.${err instanceof UploadConvertError ? err.code : 'image_unreadable'}`));
            return;
        } finally {
            if (mounted.current) setConverting(false);
        }
        if (!mounted.current) return;
        const checked = checkSocialUpload(file.type, file.size);
        if (!checked.ok) { refuse(errorCopy(t, checked.error)); return; }
        setTransfer({ file, phase: 'local', failedAt: '', progress: 0 });
        setConsent(false);
    }

    const refuse = (reason) => setError(`${reason} ${t('app.publish.uploads.transfer.selectionKept')}`);

    async function startUpload() {
        const file = transfer?.file;
        if (!file || !consent || controller.current) return;
        const active = new AbortController();
        controller.current = active;
        let phase = 'reserving';
        let measuredProgress = 0;
        setError('');
        setNotice('');
        setTransfer({ file, phase, failedAt: '', progress: 0 });
        onBusyChange?.(true);
        try {
            const uploaded = await upload(file, {
                signal: active.signal,
                onStage: (nextPhase) => {
                    phase = nextPhase;
                    setTransfer((current) => current?.file === file ? { ...current, phase: nextPhase, failedAt: '' } : current);
                },
                onProgress: (nextProgress) => {
                    measuredProgress = nextProgress;
                    setTransfer((current) => current?.file === file ? { ...current, phase: nextProgress >= 100 ? 'checking' : 'uploading', progress: nextProgress } : current);
                },
            });
            setFiles((old) => [uploaded, ...old.filter((item) => item.id !== uploaded.id)]);
            const item = { uploadId: uploaded.id, thumbUrl: uploaded.url, mediaType: uploaded.mime_type.split('/')[0], filename: uploaded.filename };
            onSelect(max === 1 ? [item] : toggleMedia(selected, item, max));
            setFocusReadyId(uploaded.id);
            setTransfer(null);
            setConsent(false);
            setNotice(t('app.publish.uploads.transfer.selected'));
        } catch (err) {
            if (active.signal.aborted) {
                setTransfer({ file, phase: 'local', failedAt: '', progress: 0 });
                setRestoreUploadFocus(true);
                setNotice(t('app.publish.uploads.transfer.canceled'));
            } else {
                setTransfer({ file, phase: 'failed', failedAt: phase, progress: measuredProgress });
                setError(`${errorCopy(t, err.code)} ${t('app.publish.uploads.transfer.retryHelp')}`);
            }
        } finally {
            controller.current = null;
            onBusyChange?.(false);
        }
    }

    async function removeFile(file) {
        setRemoving(file.id);
        setError('');
        setNotice('');
        try {
            await remove(file.id);
            setFiles((old) => old.filter((item) => item.id !== file.id));
            if (selected.some((item) => item.uploadId === file.id)) onSelect(selected.filter((item) => item.uploadId !== file.id));
            setNotice(t('app.publish.uploads.removed'));
        } catch (err) {
            setError(errorCopy(t, err.code));
        } finally {
            setRemoving(null);
        }
    }

    const busy = Boolean(transfer && ['reserving', 'uploading', 'checking'].includes(transfer.phase));
    const currentStep = transfer?.phase === 'failed' ? transfer.failedAt : transfer?.phase;
    const currentStepIndex = transferSteps.findIndex((step) => step.id === currentStep);

    return <section aria-label={t('app.publish.uploads.device')} aria-busy={busy} className="space-y-3 rounded-2xl border border-vx-border bg-vx-panel-raised p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h3 className="text-sm font-bold">{t('app.publish.uploads.title')}</h3><p className="mt-1 text-xs text-vx-fg-muted">{t('app.publish.uploads.limits')}</p></div>
            <span className="text-xs font-semibold text-vx-accent">{t('app.publish.uploads.transfer.readyCount', { count: files.length })}</span>
        </div>
        <p id={helpId} className="text-xs leading-5 text-vx-fg-muted">{t('app.publish.uploads.transfer.help')}</p>
        <input ref={input} type="file" accept={accept} onChange={chooseFile} className="sr-only" tabIndex={-1} aria-hidden="true" />
        <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={button} disabled={busy || converting} aria-describedby={helpId} onClick={() => input.current?.click()}>{t(transfer ? 'app.publish.uploads.transfer.replace' : 'app.publish.uploads.transfer.choose')}</button>
            {transfer && <button ref={uploadAction} type="button" className={`${primaryButton} ${busy ? 'cursor-wait opacity-70' : ''}`} disabled={!consent || converting} aria-disabled={busy} onClick={() => void startUpload()}>{uploadActionLabel(t, transfer, busy)}</button>}
            {busy && <button type="button" className={button} onClick={() => controller.current?.abort()}>{t('app.publish.uploads.transfer.cancel')}</button>}
        </div>
        {converting && <p role="status" className="text-sm text-vx-fg-muted">{t('app.publish.uploads.converting')}</p>}

        {transfer && <section data-testid="publish-upload-transfer" aria-label={t('app.publish.uploads.transfer.selectedFile')} className={`rounded-2xl border p-3 ${transfer.phase === 'failed' ? 'border-vx-danger/45 bg-vx-danger/[0.04]' : 'border-vx-border bg-vx-panel'}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0"><strong className="block break-all text-sm text-vx-fg">{transfer.file.name}</strong><span className="mt-0.5 block text-xs text-vx-fg-muted">{new Intl.NumberFormat(localeTag(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(transfer.file.size / 1024 / 1024)} {t('app.publish.uploads.megabytes')} · {t(transfer.file.type.startsWith('video/') ? 'app.publish.uploads.transfer.video' : 'app.publish.uploads.transfer.image')}</span></div>
                <span role="status" aria-atomic="true" className={`basis-full break-words font-vx-mono text-[10px] font-bold tracking-[0.06em] sm:basis-auto sm:text-right ${transfer.phase === 'failed' ? 'text-vx-danger' : 'text-vx-fg-body'}`}><Icon name="dot" size={10} className={`inline-block ${transfer.phase === 'failed' ? 'text-vx-danger' : 'text-vx-accent'}`} /> {transferStatus(t, transfer)}</span>
            </div>
            <ol aria-label={t('app.publish.uploads.transfer.status')} className="mt-3 grid grid-cols-3 gap-2 border-t border-vx-border pt-3">
                {transferSteps.map((step, index) => {
                    const complete = currentStepIndex > index;
                    const current = currentStepIndex === index && transfer.phase !== 'local';
                    return <li key={step.id} className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.06em] ${current ? transfer.phase === 'failed' ? 'text-vx-danger' : 'text-vx-fg' : complete ? 'text-vx-fg-body' : 'text-vx-fg-muted'}`}><span aria-hidden="true" className={`font-vx-mono ${complete ? 'text-vx-accent' : ''}`}>{complete ? <Icon name="check" size={12} /> : current ? <Icon name="dot" size={10} /> : index + 1}</span>{t(step.labelKey)}</li>;
                })}
            </ol>
            {['uploading', 'checking'].includes(transfer.phase) && <div className="mt-3 text-xs text-vx-fg-muted"><progress value={transfer.progress} max={100} aria-label={t('app.publish.uploads.transfer.measured')} className="w-full accent-vx-accent" /><span>{transfer.phase === 'checking' ? t('app.publish.uploads.transfer.checkingProgress') : t('app.publish.uploads.transfer.progress', { percent: transfer.progress })}</span></div>}
        </section>}

        <label className={`flex items-start gap-2 text-sm ${!transfer || busy ? 'text-vx-fg-muted' : ''}`}>
            <input type="checkbox" checked={consent} disabled={!transfer || busy} onChange={(event) => setConsent(event.target.checked)} className="mt-1 accent-vx-accent" />
            <span>{t('app.publish.uploads.rights')}</span>
        </label>

        {loading && <p role="status" className="text-sm text-vx-fg-muted">{t('app.publish.uploads.loading')}</p>}
        {!loading && !files.length && <p className="text-sm text-vx-fg-muted">{t('app.publish.uploads.transfer.empty')}</p>}
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {files.map((file) => <li key={file.id} className={`min-w-0 rounded-xl border p-2 ${selected.some((item) => item.uploadId === file.id) ? 'border-vx-accent bg-vx-accent/10' : 'border-vx-border bg-vx-panel'}`}>
                <button ref={focusReadyId === file.id ? readyFocus : null} type="button" aria-pressed={selected.some((item) => item.uploadId === file.id)} disabled={busy || removing !== null}
                    className="relative min-h-11 w-full rounded-lg text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent"
                    onClick={() => { const item = { uploadId: file.id, thumbUrl: file.url, mediaType: file.mime_type.split('/')[0], filename: file.filename }; onSelect(max === 1 ? [item] : toggleMedia(selected, item, max)); }}>
                    {file.mime_type.startsWith('video/') ? <video src={file.url} preload="metadata" muted playsInline className="h-24 w-full object-contain" /> : <img src={file.url} alt="" className="h-24 w-full object-contain" />}
                    {selected.some((item) => item.uploadId === file.id) && <span aria-hidden="true" className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-vx-accent text-sm font-black text-vx-accent-ink"><Icon name="check" size={14} /></span>}
                    <span className="mt-2 block break-words text-sm">{file.filename}</span>
                    <span className="text-xs text-vx-fg-muted">{selected.some((item) => item.uploadId === file.id) ? t('app.publish.uploads.selected') : ''}{new Intl.NumberFormat(localeTag(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(file.size_bytes / 1024 / 1024)} {t('app.publish.uploads.megabytes')}</span>
                    <span className="mt-1 block font-vx-mono text-[10px] font-bold tracking-[0.06em] text-vx-fg-body"><Icon name="dot" size={10} className="inline-block text-vx-accent" /> {t('app.publish.uploads.transfer.ready')}</span>
                </button>
                <button type="button" disabled={busy || removing !== null} className="vx-press mt-2 inline-flex min-h-11 items-center rounded-full px-3 text-xs font-bold text-vx-danger hover:bg-vx-danger/10" aria-label={t('app.publish.uploads.remove', { filename: file.filename })} onClick={() => setConfirmRemove(file)}>{removing === file.id ? t('app.publish.uploads.removing') : t('app.publish.common.remove')}</button>
            </li>)}
        </ul>
        {notice && <p role="status" className="text-sm text-vx-accent">{notice}</p>}
        {error && <p role="alert" className="text-sm text-vx-danger">{error}</p>}
        {confirmRemove && <ConfirmDialog
            title={t('app.publish.uploads.remove', { filename: confirmRemove.filename })}
            body={t('app.publish.uploads.transfer.removeBody')}
            confirmLabel={t('app.publish.uploads.transfer.removeConfirm')}
            tone="danger"
            onCancel={() => setConfirmRemove(null)}
            onConfirm={() => { const file = confirmRemove; setConfirmRemove(null); void removeFile(file); }}
        />}
    </section>;
}

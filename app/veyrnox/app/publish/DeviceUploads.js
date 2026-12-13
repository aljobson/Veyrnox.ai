'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { listSocialUploads, uploadSocialFile, removeSocialUpload } from '../../../lib/socialUploadsClient.js';
import { checkSocialUpload } from '../../../../lib/social/uploadPolicy.js';
import { ConfirmDialog } from '../../_components/ConfirmDialog.js';
import { toggleMedia } from '../../../../lib/social/carouselSelection.js';

const button = 'vx-press inline-flex min-h-11 items-center rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent';
const primaryButton = `${button} border-vx-accent bg-vx-accent text-vx-accent-ink hover:border-vx-accent`;
const transferSteps = [
    { id: 'reserving', label: 'Reserve' },
    { id: 'uploading', label: 'Upload' },
    { id: 'checking', label: 'Check' },
];
const errorCopy = (code) => ({
    upload_type_not_allowed: 'Choose a JPG, PNG, WebP image or an MP4 video.',
    upload_size_required: 'This file is empty. Choose another file.',
    upload_too_large: 'Images can be up to 20 MB; MP4 videos up to 100 MB.',
    upload_budget_exceeded: 'Your uploads are full (10 files or 200 MB). Remove unused files, then try again after 20 minutes.',
    upload_in_use: 'This file is used by a draft, scheduled or in-progress post. Finish or cancel that post first.',
    upload_type_mismatch: 'This file does not match its file type. Export it again and try uploading it.',
    upload_unreadable: 'This file could not be read. Export it again and try uploading it.',
}[code] || 'That did not complete. Check your connection and try again.');

function transferStatus(transfer) {
    if (transfer.phase === 'failed') {
        if (transfer.failedAt === 'reserving') return 'RESERVATION FAILED · NOTHING UPLOADED';
        if (transfer.failedAt === 'checking') return 'CHECK FAILED · CLEANUP REQUESTED';
        return 'UPLOAD FAILED · CLEANUP REQUESTED';
    }
    if (transfer.phase === 'reserving') return 'RESERVING · NOTHING UPLOADED';
    if (transfer.phase === 'uploading') return 'PRIVATE UPLOAD IN PROGRESS';
    if (transfer.phase === 'checking') return 'UPLOADED · CHECKING';
    return 'LOCAL · NOT UPLOADED';
}

function uploadActionLabel(transfer, busy) {
    if (!busy) return transfer.phase === 'failed' ? 'Retry private upload' : 'Upload privately';
    if (transfer.phase === 'reserving') return 'Reserving private upload…';
    if (transfer.phase === 'checking') return 'Checking uploaded file…';
    return 'Uploading privately…';
}

export default function DeviceUploads({ selected = [], max = 1, onSelect, onBusyChange, list = listSocialUploads, upload = uploadSocialFile, remove = removeSocialUpload }) {
    const [files, setFiles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [transfer, setTransfer] = useState(null);
    const [consent, setConsent] = useState(false);
    const [removing, setRemoving] = useState(null);
    const [confirmRemove, setConfirmRemove] = useState(null);
    const [focusReadyId, setFocusReadyId] = useState('');
    const [restoreUploadFocus, setRestoreUploadFocus] = useState(false);
    const helpId = useId();
    const input = useRef(null);
    const controller = useRef(null);
    const readyFocus = useRef(null);
    const uploadAction = useRef(null);

    useEffect(() => {
        let live = true;
        list().then((result) => { if (live) setFiles(result.uploads || []); })
            .catch(() => { if (live) setError('Could not load your uploads. Try refreshing this page.'); })
            .finally(() => { if (live) setLoading(false); });
        return () => { live = false; controller.current?.abort(); };
    }, [list]);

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

    function chooseFile(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || controller.current) return;
        const checked = checkSocialUpload(file.type, file.size);
        if (!checked.ok) {
            setError(`${errorCopy(checked.error)} Your current local selection is unchanged.`);
            setNotice('');
            return;
        }
        setTransfer({ file, phase: 'local', failedAt: '', progress: 0 });
        setConsent(false);
        setError('');
        setNotice('');
    }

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
            setNotice('Uploaded and selected. Nothing is posted until you choose Post now or Schedule post.');
        } catch (err) {
            if (active.signal.aborted) {
                setTransfer({ file, phase: 'local', failedAt: '', progress: 0 });
                setRestoreUploadFocus(true);
                setNotice('Upload canceled. No post was created; the local file is ready to retry.');
            } else {
                setTransfer({ file, phase: 'failed', failedAt: phase, progress: measuredProgress });
                setError(`${errorCopy(err.code)} No post was created; the local file is ready to retry.`);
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
            setNotice('Removed from your uploads. Storage is freed within 20 minutes.');
        } catch (err) {
            setError(errorCopy(err.code));
        } finally {
            setRemoving(null);
        }
    }

    const busy = Boolean(transfer && ['reserving', 'uploading', 'checking'].includes(transfer.phase));
    const currentStep = transfer?.phase === 'failed' ? transfer.failedAt : transfer?.phase;
    const currentStepIndex = transferSteps.findIndex((step) => step.id === currentStep);

    return <section aria-label="Device uploads" aria-busy={busy} className="space-y-3 rounded-2xl border border-vx-border bg-vx-panel-raised p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h3 className="text-sm font-bold">Your uploads</h3><p className="mt-1 text-xs text-vx-fg-muted">JPG, PNG or WebP up to 20 MB · MP4 up to 100 MB</p></div>
            <span className="font-vx-mono text-[9px] font-bold uppercase tracking-[0.1em] text-vx-accent">{files.length} ready · no generation Credits</span>
        </div>
        <p id={helpId} className="text-xs leading-5 text-vx-fg-muted">Choose a file locally, review it, then confirm your rights before private transfer. Ready files stay in Publish uploads until removed; nothing is posted from this panel.</p>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,video/mp4" onChange={chooseFile} className="sr-only" tabIndex={-1} aria-hidden="true" />
        <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={button} disabled={busy} aria-describedby={helpId} onClick={() => input.current?.click()}>{transfer ? 'Replace local file' : 'Choose from device'}</button>
            {transfer && <button ref={uploadAction} type="button" className={`${primaryButton} ${busy ? 'cursor-wait opacity-70' : ''}`} disabled={!consent} aria-disabled={busy} onClick={() => void startUpload()}>{uploadActionLabel(transfer, busy)}</button>}
            {busy && <button type="button" className={button} onClick={() => controller.current?.abort()}>Cancel private upload</button>}
        </div>

        {transfer && <section data-testid="publish-upload-transfer" aria-label="Selected device file" className={`rounded-2xl border p-3 ${transfer.phase === 'failed' ? 'border-vx-danger/45 bg-vx-danger/[0.04]' : 'border-vx-border bg-vx-panel'}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0"><strong className="block break-all text-sm text-vx-fg">{transfer.file.name}</strong><span className="mt-0.5 block text-xs text-vx-fg-muted">{(transfer.file.size / 1024 / 1024).toFixed(1)} MB · {transfer.file.type.startsWith('video/') ? 'video' : 'image'}</span></div>
                <span role="status" aria-atomic="true" className={`basis-full break-words font-vx-mono text-[10px] font-bold tracking-[0.06em] sm:basis-auto sm:text-right ${transfer.phase === 'failed' ? 'text-vx-danger' : 'text-vx-fg-body'}`}><span aria-hidden="true" className={transfer.phase === 'failed' ? 'text-vx-danger' : 'text-vx-accent'}>●</span> {transferStatus(transfer)}</span>
            </div>
            <ol aria-label="Private upload status" className="mt-3 grid grid-cols-3 gap-2 border-t border-vx-border pt-3">
                {transferSteps.map((step, index) => {
                    const complete = currentStepIndex > index;
                    const current = currentStepIndex === index && transfer.phase !== 'local';
                    return <li key={step.id} className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.06em] ${current ? transfer.phase === 'failed' ? 'text-vx-danger' : 'text-vx-fg' : complete ? 'text-vx-fg-body' : 'text-vx-fg-muted'}`}><span aria-hidden="true" className={`font-vx-mono ${complete ? 'text-vx-accent' : ''}`}>{complete ? '✓' : current ? '●' : index + 1}</span>{step.label}</li>;
                })}
            </ol>
            {['uploading', 'checking'].includes(transfer.phase) && <div className="mt-3 text-xs text-vx-fg-muted"><progress value={transfer.progress} max={100} aria-label="Measured upload progress" className="w-full accent-vx-accent" /><span>{transfer.phase === 'checking' ? '100% transferred · checking file type and readiness' : `${transfer.progress}% transferred`}</span></div>}
        </section>}

        <label className={`flex items-start gap-2 text-sm ${!transfer || busy ? 'text-vx-fg-muted' : ''}`}>
            <input type="checkbox" checked={consent} disabled={!transfer || busy} onChange={(event) => setConsent(event.target.checked)} className="mt-1 accent-vx-accent" />
            <span>I own this content or have permission to store and publish it.</span>
        </label>

        {loading && <p role="status" className="text-sm text-vx-fg-muted">Loading your uploads…</p>}
        {!loading && !files.length && <p className="text-sm text-vx-fg-muted">No ready uploads yet. Choose a file from your device.</p>}
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {files.map((file) => <li key={file.id} className={`min-w-0 rounded-xl border p-2 ${selected.some((item) => item.uploadId === file.id) ? 'border-vx-accent bg-vx-accent/10' : 'border-vx-border bg-vx-panel'}`}>
                <button ref={focusReadyId === file.id ? readyFocus : null} type="button" aria-pressed={selected.some((item) => item.uploadId === file.id)} disabled={busy || removing !== null}
                    className="relative min-h-11 w-full rounded-lg text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent"
                    onClick={() => onSelect({ uploadId: file.id, thumbUrl: file.url, mediaType: file.mime_type.split('/')[0], filename: file.filename })}>
                    {file.mime_type.startsWith('video/') ? <video src={file.url} preload="metadata" muted playsInline className="h-24 w-full object-contain" /> : <img src={file.url} alt="" className="h-24 w-full object-contain" />}
                    {selected.some((item) => item.uploadId === file.id) && <span aria-hidden="true" className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-vx-accent text-sm font-black text-vx-accent-ink">✓</span>}
                    <span className="mt-2 block break-words text-sm">{file.filename}</span>
                    <span className="text-xs text-vx-fg-muted">{selected.some((item) => item.uploadId === file.id) ? 'Selected · ' : ''}{(file.size_bytes / 1024 / 1024).toFixed(1)} MB</span>
                    <span className="mt-1 block font-vx-mono text-[10px] font-bold tracking-[0.06em] text-vx-fg-body"><span aria-hidden="true" className="text-vx-accent">●</span> READY · PRIVATE</span>
                </button>
                <button type="button" disabled={busy || removing !== null} className="vx-press mt-2 inline-flex min-h-11 items-center rounded-full px-3 text-xs font-bold text-vx-danger hover:bg-vx-danger/10" aria-label={`Remove ${file.filename}`} onClick={() => setConfirmRemove(file)}>{removing === file.id ? 'Removing…' : 'Remove'}</button>
            </li>)}
        </ul>
        {notice && <p role="status" className="text-sm text-vx-accent">{notice}</p>}
        {error && <p role="alert" className="text-sm text-vx-danger">{error}</p>}
        {confirmRemove && <ConfirmDialog
            title={`Remove ${confirmRemove.filename}?`}
            body="This file will leave your Publish uploads. If it is selected here, it will also be cleared from this post."
            confirmLabel="Remove upload"
            tone="danger"
            onCancel={() => setConfirmRemove(null)}
            onConfirm={() => { const file = confirmRemove; setConfirmRemove(null); void removeFile(file); }}
        />}
    </section>;
}

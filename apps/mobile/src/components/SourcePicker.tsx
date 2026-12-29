import { LibraryVideoPreview } from './library/LibraryVideoPreview';
import { rawText } from '../lib/i18n/translate';
import { Text, Button, Icon, themedStyles, useThemedStyles } from './ui';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { getCacheUser, subscribeCacheUser } from '../lib/appCache';
import { claimDrawFile, deleteDrawFile, isDrawFile, releaseDrawFile } from '../lib/drawFiles';
import { loadDrawOnImage } from '../lib/drawLoader';
import type { ApiClient } from '../lib/api';
import { JobThumb, useAssetLinks } from './JobThumb';
import { LibraryChooser } from './LibraryChooser';
import { t, plural } from '../lib/i18n';
import { frameRatio } from '../lib/aspectFrame';
import { discardFramed, reframePicked } from '../lib/reframePicked';
import type { LibraryChoice } from '../lib/librarySource';
import { checkPicked, pickedProblem, type PickedFile, type Slot, type GenerationReference } from '../lib/sources';
import { pickedImageFile } from '../lib/pickedImage';
import { uploadMessage, isConsentDeclined, uploadSource } from '../lib/uploads';
import { ds } from '../theme';

interface SourcePickerProps {
    readonly slot: Slot;
    readonly libraryOnly?: boolean;
    readonly references?: readonly GenerationReference[];
    readonly onReferences?: (references: readonly GenerationReference[]) => void;
    readonly api: ApiClient;
    // The storage key once the file is uploaded, or undefined when it is removed or fails.
    readonly onChange: (key: string | undefined) => void;
    // A Library creation chosen instead of an upload (its job id), or undefined when removed. Without it the choice is not offered.
    readonly onLibrary?: (jobId: string | undefined) => void;
    // True while a file is being sent, so the form does not run without a file still on its way.
    readonly onBusy: (busy: boolean) => void;
    // A file the app already holds (the Oddlings "animate this portrait" start image). It goes through the same checks and
    // upload as a picked file, once, as soon as it is given.
    readonly initial?: PickedFile | null;
    readonly drawable?: boolean;
    readonly replaceable?: boolean;
    // Name each file @Image1, @Video1 ... beside it, in order, when the prompt refers to files that way.
    readonly tokens?: boolean;
    // A line under the slot's name saying what it is for (the photo a template needs).
    readonly hint?: string;
    // A source uploaded on the preceding guided-tool screen. The key itself is
    // held by the parent; this only renders the picker in its ready state.
    readonly initialReady?: boolean;
    // Storage key of an already-uploaded source so its local preview thumbnail renders instead of a generic icon.
    readonly initialUploadKey?: string;
    // Library creation id when an existing reference came from the user's Library.
    readonly initialAssetId?: string;
    // Human-readable state for a preselected Library creation. The route never carries its asset URL.
    readonly initialReadyLabel?: string;
    // A "w:h" ratio the photo is cropped to before it is uploaded (image-to-video models that take no ratio): '' sends it as it is.
    readonly frame?: string;
}

type Status = { readonly step: 'empty' } | { readonly step: 'uploading'; readonly fraction: number } | { readonly step: 'ready' };

const TOKEN = { image: 'Image', video: 'Video', audio: 'Audio' } as const;
const NOUN = { image: 'image', video: 'video', audio: 'audio file' } as const;
// A held file with no picture of its own (a draft or a model switch kept the upload, not the local copy) shows its kind, never a blank box.
const KIND_ICON = { image: 'image', video: 'video', audio: 'audio' } as const;

// In-memory local preview URIs for uploaded files in the current account session so main Create tiles show real thumbnails.
const uploadPreviews = new Map<string, string>();
let uploadPreviewOwner: string | undefined = getCacheUser();
subscribeCacheUser(() => {
    uploadPreviews.clear();
    uploadPreviewOwner = getCacheUser();
});
export function rememberUploadPreview(key: string, uri: string | null): void {
    const owner = getCacheUser();
    if (owner !== uploadPreviewOwner) { uploadPreviews.clear(); uploadPreviewOwner = owner; }
    if (uri) uploadPreviews.set(key, uri); else uploadPreviews.delete(key);
}
export function getUploadPreview(key: string): string | null {
    if (getCacheUser() !== uploadPreviewOwner) { uploadPreviews.clear(); uploadPreviewOwner = getCacheUser(); return null; }
    return uploadPreviews.get(key) ?? null;
}
function isRememberedPreview(uri: string | null | undefined): boolean {
    if (!uri) return false;
    for (const saved of uploadPreviews.values()) if (saved === uri) return true;
    return false;
}

export async function choose(kind: Slot['kind'], onConverting?: () => void): Promise<PickedFile | null> {
    if (kind === 'audio') {
        const res = await DocumentPicker.getDocumentAsync({ type: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave'], copyToCacheDirectory: true });
        const a = res.canceled ? null : res.assets[0];
        return a ? { uri: a.uri, mimeType: a.mimeType, size: a.size } : null;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: kind === 'image' ? ['images'] : ['videos'],
        quality: 1,
        // Hands back JPEG and H.264 MP4 rather than HEIC or QuickTime, which the server does not accept.
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return null;
    if (kind === 'image') { onConverting?.(); return pickedImageFile(a); }
    return { uri: a.uri, mimeType: a.mimeType, size: a.fileSize, width: a.width, height: a.height, durationSeconds: typeof a.duration === 'number' ? a.duration / 1000 : undefined };
}

// Each row retains its own upload controller, progress and cancellation.
export function SourcePicker(props: SourcePickerProps) {
    return props.onReferences ? <ReferencePicker {...props} /> : <SourceFilePicker {...props} />;
}
function ReferencePicker(props: SourcePickerProps) {
    const styles = useThemedStyles(sheets);
    const serial = useRef(props.references?.length || 1);
    const [rows, setRows] = useState(() => (props.references?.length ? props.references : [undefined]).map((reference, id) => ({ id, reference })));
    const current = useRef(rows);
    const busy = useRef(new Set<number>());
    const max = props.slot.maxFiles ?? 1;
    // References that arrive from outside (files attached from the device) join as new rows; rows being edited stay mounted.
    const refId = (r: GenerationReference) => r.origin === 'upload' ? `u:${r.key}` : `a:${r.asset_id}`;
    // The form passes a new array on every render, so only a change in what it holds counts as references arriving. Otherwise a
    // row cleared a moment ago (a photo being replaced for a new frame) would come straight back from the form's stale copy as a second row.
    const seen = useRef<string | null>(null);
    useEffect(() => {
        const held = props.references ?? [];
        const signature = held.map(refId).join('|');
        if (seen.current === signature) return;
        seen.current = signature;
        const have = new Set(current.current.flatMap(row => row.reference ? [refId(row.reference)] : []));
        const incoming = held.filter(r => !have.has(refId(r)));
        if (!incoming.length) return;
        const kept = current.current.filter(row => row.reference || busy.current.has(row.id));
        const next = [...kept, ...incoming.map(reference => ({ id: serial.current++, reference }))];
        current.current = next; setRows(next);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the references the form holds
    }, [props.references]);
    function change(next: typeof rows) {
        current.current = next; setRows(next);
        props.onReferences?.(next.flatMap(row => row.reference ? [row.reference] : []));
    }
    function reference(id: number, value: GenerationReference | undefined, origin: 'upload' | 'asset') {
        change(current.current.map(row => row.id !== id ? row : { ...row, reference: value || (row.reference?.origin === origin ? undefined : row.reference) }));
    }
    function move(index: number, target: number) {
        const next = [...current.current]; next.splice(target, 0, next.splice(index, 1)[0]); change(next);
    }
    return <View style={{ gap: ds.space.md }}>
        {max > 1 && <Text variant="caption" tone="tertiary" style={styles.hint}>{`${plural('app.create.sources.maxFiles', max)} · ${rows.filter(row => row.reference).length}/${max}`}</Text>}
        {rows.filter(row => row.reference).length > max && <Text variant="body" tone="danger" accessibilityRole="alert" style={styles.error}>{plural('app.create.sources.overLimit', max)}</Text>}
        {rows.map((row, index) => <View key={row.id} style={{ gap: ds.space.sm }}>
            {props.tokens && <Text variant="caption" tone="tertiary" style={styles.hint} accessibilityLabel={`${NOUN[props.slot.kind]} ${index + 1}`}>{`@${TOKEN[props.slot.kind]}${index + 1}`}</Text>}
            <SourceFilePicker {...props} slot={{ ...props.slot, required: props.slot.required && index === 0 }}
                initial={row.id === 0 ? props.initial : null} initialReady={!!row.reference}
                initialAssetId={row.reference?.origin === 'asset' ? row.reference.asset_id : undefined}
                initialUploadKey={row.reference?.origin === 'upload' ? row.reference.key : undefined}
                onChange={key => reference(row.id, key ? { slot: props.slot.slot, origin: 'upload', key } : undefined, 'upload')}
                onLibrary={props.onLibrary ? asset_id => reference(row.id, asset_id ? { slot: props.slot.slot, origin: 'asset', asset_id } : undefined, 'asset') : undefined}
                onBusy={value => { if (value) busy.current.add(row.id); else busy.current.delete(row.id); props.onBusy(busy.current.size > 0); }} />
            <View style={styles.row}>
                {index > 0 && <Button variant="secondary" accessibilityRole="button" accessibilityLabel={t('app.create.sources.moveEarlier')} onPress={() => move(index, index - 1)} label={t('app.create.sources.moveEarlier')} icon="arrowUp" iconOnly />}
                {index < rows.length - 1 && <Button variant="secondary" accessibilityRole="button" accessibilityLabel={t('app.create.sources.moveLater')} onPress={() => move(index, index + 1)} label={t('app.create.sources.moveLater')} icon="arrowDown" iconOnly />}
            </View>
        </View>)}
        {rows.length < max && <Button variant="secondary" accessibilityRole="button" onPress={() => change([...current.current, { id: serial.current++, reference: undefined }])} label={t(props.slot.kind === 'image' ? 'app.create.sources.image.add' : props.slot.kind === 'video' ? 'app.create.sources.video.add' : 'app.create.sources.audio.add')} icon="paperclip" />}
    </View>;
}

function SourceFilePicker({ slot, libraryOnly, api, onChange, onLibrary, onBusy, initial, drawable = false, replaceable = false, hint, initialReady = false, initialReadyLabel, initialAssetId, initialUploadKey, frame = '' }: SourcePickerProps & { readonly initialAssetId?: string; readonly initialUploadKey?: string }) {
    const styles = useThemedStyles(sheets);
    const links = useAssetLinks(api);
    // The Library creation in this slot, so its picture shows beside it (nothing is uploaded for it).
    const [libraryJob, setLibraryJob] = useState<string | null>(initialAssetId ?? null);
    const [status, setStatus] = useState<Status>(initialReady ? { step: 'ready' } : { step: 'empty' });
    const [preview, setPreview] = useState<string | null>(() => (slot.kind !== 'audio' && initialUploadKey ? getUploadPreview(initialUploadKey) : null));
    const shownPreview = preview ?? (status.step === 'ready' && slot.kind !== 'audio' && initialUploadKey ? getUploadPreview(initialUploadKey) : null);
    const [error, setError] = useState<string | null>(null);
    const [choosing, setChoosing] = useState(false);
    const [libraryName, setLibraryName] = useState<string | null>(initialReadyLabel ?? null);
    const [drawing, setDrawing] = useState<number | null>(null);
    const DrawScreen = useMemo(() => drawable ? loadDrawOnImage() : null, [drawable]);
    const owned = useRef<string | null>(null);
    const mounted = useRef(true);
    const drawEpoch = useRef(0);
    const pickRun = useRef(0);
    const controller = useRef<AbortController | null>(null);
    // Conversions holding busy, and whether an upload does: busy clears only when neither is left.
    const converting = useRef(0);
    const uploading = useRef(false);
    // The photo as picked (to crop again when the frame changes) and the cropped copy in the cache, if any.
    const source = useRef<PickedFile | null>(null);
    const framed = useRef<string | null>(null);

    useEffect(
        () => {
            mounted.current = true;
            return () => {
                mounted.current = false;
                if (!isRememberedPreview(framed.current)) discardFramed(framed.current ?? undefined);
                pickRun.current++;
                drawEpoch.current++;
                releaseOwned();
                controller.current?.abort();
                onBusy(false);
            };
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup on unmount only
        [],
    );

    function releaseOwned() {
        if (owned.current) { releaseDrawFile(owned.current); owned.current = null; }
    }
    useEffect(() => subscribeCacheUser(() => {
        pickRun.current++;
        drawEpoch.current++;
        setDrawing(null);
        if (owned.current) remove();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- current owner is held in a ref
    }), []);

    async function pick() {
        const run = ++pickRun.current, owner = getCacheUser();
        const current = () => run === pickRun.current && mounted.current && owner === getCacheUser();
        setError(null);
        let file: PickedFile | null;
        // Converting a photo happens after the picker closes; Generate waits for it (an upload in flight already holds busy).
        const holdsBusy = status.step !== 'uploading';
        let held = false;
        // The upload takes over busy from the conversion (handOff); a cancel, failure or rejected file releases it.
        const handOff = () => { if (held) { held = false; converting.current--; } };
        const release = () => { if (!held) return; handOff(); if (mounted.current && converting.current === 0 && !uploading.current) onBusy(false); };
        try {
            file = await choose(slot.kind, () => { if (holdsBusy && current()) { held = true; converting.current++; onBusy(true); } });
        } catch {
            release();
            if (!current()) return;
            setError(t('sourcePicker.couldnotopenyourfilesCheckthe'));
            return;
        }
        if (!current() || !file) { release(); return; }
        await accept(file, release, handOff);
    }

    async function accept(file: PickedFile, release?: () => void, handOff?: () => void) {
        setError(null);
        const checked = checkPicked(slot.kind, file, slot);
        if (!checked.ok) {
            release?.();
            if (isDrawFile(file.uri)) deleteDrawFile(file.uri);
            setError(pickedProblem(checked.error, slot.kind));
            return;
        }
        if (owned.current !== file.uri) {
            releaseOwned();
            if (isDrawFile(file.uri)) { claimDrawFile(file.uri); owned.current = file.uri; }
        }
        handOff?.();
        controller.current?.abort();
        const current = new AbortController();
        controller.current = current;
        source.current = file;
        setPreview(slot.kind !== 'audio' ? file.uri : null);
        // An upload replaces a Library file chosen earlier for this slot.
        setLibraryName(null);
        setLibraryJob(null);
        onLibrary?.(undefined);
        setStatus({ step: 'uploading', fraction: 0 });
        onChange(undefined);
        onBusy(true);
        uploading.current = true;
        try {
            let sent = file;
            if (slot.kind === 'image' && frame) {
                try {
                    const cropped = await reframePicked(file, frame);
                    if (current.signal.aborted || !mounted.current) { if (cropped.framed) discardFramed(cropped.uri); return; }
                    if (cropped.framed) sent = cropped;
                } catch { /* Cannot crop here: the photo goes as it is and the server's own checks decide. */ }
            }
            if (framed.current !== sent.uri) { discardFramed(framed.current ?? undefined); framed.current = sent === file ? null : sent.uri; }
            if (sent !== file) setPreview(sent.uri);
            const key = await uploadSource(api, sent, sent === file ? checked.contentType : 'image/jpeg', (fraction) => { if (!current.signal.aborted) setStatus({ step: 'uploading', fraction }); }, current.signal);
            if (current.signal.aborted || !mounted.current) return;
            if (slot.kind !== 'audio') rememberUploadPreview(key, sent.uri);
            setStatus({ step: 'ready' });
            onChange(key);
            uploading.current = false;
            onBusy(false);
        } catch (err) {
            if (current.signal.aborted) return;
            uploading.current = false;
            onBusy(false);
            setStatus({ step: 'empty' });
            setPreview(null);
            releaseOwned();
            setError(isConsentDeclined(err) ? null : uploadMessage(err));
        }
    }

    // Choosing another frame crops the photo already picked again; the new upload replaces the old key.
    const shownFrame = useRef(frame);
    useEffect(() => {
        if (shownFrame.current === frame) return;
        shownFrame.current = frame;
        if (source.current && slot.kind === 'image' && status.step === 'ready' && !libraryJob) void accept(source.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the frame only
    }, [frame]);

    // The given file is sent once; choosing or removing something afterwards is the person's own call.
    const sentInitial = useRef<string | null>(null);
    useEffect(() => {
        if (!initial || sentInitial.current === initial.uri) return;
        sentInitial.current = initial.uri;
        void accept(initial);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per given file
    }, [initial]);

    function chooseFromLibrary(choice: LibraryChoice) {
        releaseOwned();
        drawEpoch.current++;
        setDrawing(null);
        controller.current?.abort();
        uploading.current = false;
        onBusy(false);
        setError(null);
        setPreview(null);
        setLibraryName(choice.name);
        setLibraryJob(choice.jobId);
        setStatus({ step: 'ready' });
        onChange(undefined);
        onLibrary?.(choice.jobId);
    }

    function remove() {
        source.current = null;
        discardFramed(framed.current ?? undefined); framed.current = null;
        releaseOwned();
        drawEpoch.current++;
        setDrawing(null);
        controller.current?.abort();
        setLibraryName(null);
        setLibraryJob(null);
        onLibrary?.(undefined);
        uploading.current = false;
        onBusy(false);
        setStatus({ step: 'empty' });
        setPreview(null);
        setError(null);
        onChange(undefined);
    }

    return (
        <View style={styles.box}>
            <Text variant="bodyStrong" tone="primary" style={styles.label}>
                {slot.label}
                {slot.required ? '' : t('sourcePicker.optional')}
            </Text>
            {hint ? <Text variant="footnote" tone="tertiary" style={styles.slotHint}>{hint}</Text> : null}
            {status.step === 'empty' ? libraryOnly ? null : (
                <Button variant="secondary" accessibilityRole="button" accessibilityLabel={rawText(t('sourcePicker.choosefor', { value1: NOUN[slot.kind], value2: slot.label }))} onPress={pick} icon="paperclip" label={t('sourcePicker.choose', { value1: NOUN[slot.kind] })} />
            ) : (
                <View style={styles.row}>
                    {shownPreview && slot.kind === 'video' ? <View style={styles.thumb}><LibraryVideoPreview key={shownPreview} url={shownPreview} /></View> : shownPreview ? <Image source={{ uri: shownPreview }} style={frame ? [styles.thumb, { width: Math.round(64 * frameRatio(frame)) }] : styles.thumb} contentFit="cover" /> : libraryJob ? <JobThumb playVideo links={links} jobId={libraryJob} size={64} /> : <View style={[styles.thumb, styles.thumbPlain, styles.thumbGlyph]} accessible={false} importantForAccessibility="no-hide-descendants"><Icon name={KIND_ICON[slot.kind]} size={24} /></View>}
                    <View style={styles.grow}>
                        {status.step === 'uploading' ? (
                            <View style={styles.status}>
                                <ActivityIndicator color={styles.accentInk.color} />
                                <Text accessibilityLiveRegion="polite" variant="body" tone="secondary" style={styles.body}>{t('sourcePicker.uploading', { value1: Math.round(status.fraction * 100) })}</Text>
                            </View>
                        ) : (
                            <Text accessibilityLiveRegion="polite" variant="body" tone="secondary" style={styles.body}>{libraryName ? t('libsrc.ready', { name: libraryName }) : t('sourcePicker.ready')}</Text>
                        )}
                    </View>
                    <Button variant="secondary" accessibilityRole="button" accessibilityLabel={rawText(t('sourcePicker.remove', { value1: slot.label }))} onPress={remove} hitSlop={12} label={status.step === 'uploading' ? t('sourcePicker.cancel') : t('sourcePicker.remove2')} />
                </View>
            )}
            {!libraryOnly && replaceable && status.step === 'ready' && <Button variant="secondary" accessibilityLabel={rawText(`${slot.label}: ${t('presets.use.photoReplace')}`)} label={t('presets.use.photoReplace')} onPress={pick} />}
            {status.step === 'empty' && onLibrary ? (
                <Button variant="secondary" accessibilityRole="button" accessibilityLabel={rawText(t('libsrc.chooseLabel', { kind: NOUN[slot.kind], slot: slot.label }))} onPress={() => setChoosing(true)} label={t('libsrc.choose')} />
            ) : null}
            {drawable && DrawScreen && status.step === 'ready' && shownPreview && !libraryName ? (
                <Button variant="secondary" accessibilityRole="button" accessibilityLabel={t('draw.open')} onPress={() => setDrawing(++drawEpoch.current)} label={t('draw.open')} />
            ) : null}
            {drawing !== null && DrawScreen && shownPreview ? <DrawScreen uri={shownPreview} maxPixels={slot.maxPixels} onCancel={() => { drawEpoch.current++; setDrawing(null); }} onDone={file => {
                if (!mounted.current || drawing !== drawEpoch.current) { deleteDrawFile(file.uri); return; }
                drawEpoch.current++;
                setDrawing(null);
                void accept(file);
            }} /> : null}
            {choosing ? <LibraryChooser api={api} kind={slot.kind} onPick={chooseFromLibrary} onClose={() => setChoosing(false)} /> : null}
            {slot.kind === 'video' && slot.minSeconds != null ? <Text variant="caption" tone="tertiary" style={styles.hint}>{t('app.create.sources.video.mp4Hint')}</Text> : null}
            {slot.minSeconds ? <Text variant="caption" tone="tertiary" style={styles.hint}>{slot.maxSeconds
                ? t('app.create.sources.secondsRange', { min: slot.minSeconds, max: slot.maxSeconds })
                : t('app.create.sources.minSeconds', { min: slot.minSeconds })}</Text>
                : slot.maxSeconds ? <Text variant="caption" tone="tertiary" style={styles.hint}>{t('sourcePicker.uptoseconds', { value1: slot.maxSeconds })}</Text> : null}
            {slot.minSide || slot.maxSide ? <Text variant="caption" tone="tertiary" style={styles.hint}>{slot.minSide && slot.maxSide
                ? t('app.create.sources.sideRange', { min: slot.minSide, max: slot.maxSide })
                : slot.minSide ? t('app.create.sources.minSide', { min: slot.minSide }) : t('app.create.sources.maxSide', { max: slot.maxSide! })}</Text> : null}
            {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" variant="body" tone="danger" style={styles.error}>{error}</Text> : null}
        </View>
    );
}

const sheets = themedStyles((p) => ({
    accentInk: { color: p.accent },
    box: { gap: ds.space.sm },
    label: { color: p.textPrimary, },
    slotHint: { color: p.textTertiary, },
    row: { flexDirection: 'row', alignItems: 'center', gap: ds.space.md },
    thumb: { width: 64, height: 64, borderRadius: ds.radius.sm, backgroundColor: p.bgElevated1 },
    thumbPlain: { borderColor: p.borderSubtle, borderWidth: 1 },
    thumbGlyph: { alignItems: 'center', justifyContent: 'center' },
    grow: { flex: 1 },
    status: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    body: { color: p.textSecondary },
    hint: { color: p.textTertiary, },
    error: { color: p.danger },
}));

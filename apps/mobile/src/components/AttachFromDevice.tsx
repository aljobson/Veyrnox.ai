import { rawText } from '../lib/i18n/translate';
import { plural, t } from '../lib/i18n';
import { Text, Button, themedStyles, useThemedStyles } from './ui';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { View, type ScrollView } from 'react-native';
import type { ApiClient } from '../lib/api';
import { attachCapacity, planAttachments, planOpenForm } from '../lib/attachModel';
import { LibraryMultiPicker, type LibraryPick } from './LibraryMultiPicker';
import type { CreativeSourceHandoff } from '../lib/creativeSourceHandoff';
import { createHandoff, referenceKind, uniqueReferences, type FormSnapshot } from '../lib/createHandoff';
import { useHandoffScope } from '../lib/useHandoffScope';
import type { GenerationReference } from '../lib/sources';
import { batchCost, freeLeftFor, imageCount, optionsFor, resolveTier } from '../lib/createOptions';
import { estimateCredits, fetchCatalog, kindOf, type CatalogModel } from '../lib/media';
import { checkPicked, kindOfMime, pickedProblem, slotsFor, type PickedFile, type SlotKind, type SlotName } from '../lib/sources';
import { pickedImageFile } from '../lib/pickedImage';
import { isConsentDeclined, uploadMessage, uploadSource } from '../lib/uploads';
import { rememberUploadPreview } from './SourcePicker';
import { useReferencePreview, useAssetLinks, type AssetLinks } from './JobThumb';
import { ds } from '../theme';

type Source = 'photos' | 'files' | 'library';
interface Picked {
    readonly kind: SlotKind;
    readonly file: PickedFile;
    readonly contentType: string;
}
// The files the open model had no slot for, kept so a person's explicit "Switch to" can place them without picking again.
interface SwitchOffer {
    readonly model: CatalogModel;
    readonly files: PickedFile[];
    readonly library: readonly LibraryPick[];
}

function PendingPreview({ links, jobId, uri, video }: { links: AssetLinks; jobId?: string; uri?: string; video: boolean }) {
    const styles = useThemedStyles(sheets);
    const preview = useReferencePreview(links, jobId, uri ?? null, video);
    return <View accessible accessibilityLabel={preview.description} style={preview.unavailable ? styles.unavailable : styles.preview}>
        {preview.media}
    </View>;
}

function PendingMedia({ offer, api }: { offer: SwitchOffer; api: ApiClient }) {
    const links = useAssetLinks(api);
    const styles = useThemedStyles(sheets);
    return <View style={styles.row}>
        {offer.library.map(item => item.kind === 'audio' ? <Text key={item.jobId}>{item.name}</Text>
            : <PendingPreview key={item.jobId} links={links} jobId={item.jobId} video={item.kind === 'video'} />)}
        {offer.files.map(file => {
            const kind = kindOfMime(file.mimeType);
            return kind === 'image' || kind === 'video' ? <PendingPreview key={file.uri} links={links} uri={file.uri} video={kind === 'video'} /> : null;
        })}
    </View>;
}

const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave'];

// Several files at once, from Photos (pictures and videos) or Files (anything the server takes).
async function chooseMany(source: Source): Promise<PickedFile[]> {
    if (source === 'files') {
        const res = await DocumentPicker.getDocumentAsync({ type: FILE_TYPES, multiple: true, copyToCacheDirectory: true });
        return res.canceled ? [] : res.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType, size: a.size }));
    }
    const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        quality: 1,
        // Hands back JPEG and H.264 MP4 rather than HEIC or QuickTime, which the server does not accept.
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (res.canceled) return [];
    // One at a time, so several large photos are never decoded together. A photo that cannot be converted
    // stays as picked: the per-file check reports it and the other picks are kept.
    const files: PickedFile[] = [];
    for (const a of res.assets) {
        if (a.type === 'video' || a.mimeType?.startsWith('video/')) {
            files.push({ uri: a.uri, mimeType: a.mimeType, size: a.fileSize, durationSeconds: typeof a.duration === 'number' ? a.duration / 1000 : undefined });
            continue;
        }
        try { files.push(await pickedImageFile(a)); } catch { files.push({ uri: a.uri, mimeType: a.mimeType ?? undefined, size: a.fileSize }); }
    }
    return files;
}

interface Props {
    readonly api: ApiClient;
    readonly current: CatalogModel | null;
    // What the open form already holds (prompt, length, shape, template). It rides along to the reopened form, so
    // attaching files never throws away a template's prompt or the words already typed.
    readonly freeMap?: Readonly<Record<string, number>> | null;
    readonly settings?: FormSnapshot;
    readonly references?: readonly GenerationReference[];
    readonly previous?: Partial<CreativeSourceHandoff>;
    readonly carry?: Readonly<Record<string, string>>;
    // When given, files are placed on the open form and the model never changes.
    readonly onPlaced?: (added: GenerationReference[]) => void;
    // True while a source upload on the form is in flight: attaching waits so nothing is replaced under it.
    readonly blocked?: boolean;
    readonly scroll?: RefObject<ComponentRef<typeof ScrollView> | null>;
    readonly onUnresolved?: (value: boolean) => void;
    readonly onBusy?: (busy: boolean) => void;
    // The Create tab shows the other model in place; standalone forms update their current route parameters.
    readonly onOpen?: (route: ReturnType<typeof createHandoff>) => void;
}

// Always shown: pick several pictures, videos and audio files, and files are placed on this form and the model never changes. Only with no open model does the app choose one.
export function AttachFromDevice({ api, current, carry, settings, freeMap, references = [], previous, onPlaced, blocked = false, onBusy, onOpen, scroll, onUnresolved }: Props) {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const begin = useHandoffScope();
    const [busy, setBusy] = useState<Source | null>(null);
    const [progress, setProgress] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [choosingLibrary, setChoosingLibrary] = useState(false);
    const [offer, setOffer] = useState<SwitchOffer | null>(null);
    const notice = useRef<ComponentRef<typeof View>>(null);
    const unresolved = !!offer || !!error;
    useEffect(() => { onUnresolved?.(unresolved); }, [onUnresolved, unresolved]);
    useEffect(() => () => onUnresolved?.(false), [onUnresolved]);
    function revealNotice() {
        const parent = scroll?.current;
        const content = parent?.getInnerViewRef?.();
        if (parent && content) notice.current?.measureLayout(content, (_, y) => {
            parent.scrollTo({ y: Math.max(0, y - 12), animated: false });
        });
    }
    useEffect(() => { onBusy?.(busy !== null); }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => onBusy?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

    async function attach(source: Exclude<Source, 'library'>) {
        const valid = begin();
        setError(null);
        setOffer(null);
        setBusy(source);
        try {
            let files: PickedFile[];
            try {
                files = await chooseMany(source);
            } catch {
                if (valid()) setError(t('attachFromDevice.couldnotopenyourfilesCheckthe'));
                return;
            }
            if (!valid() || !files.length) return;
            await place(files, [], valid);
        } catch (err) {
            if (valid()) setError(isConsentDeclined(err) ? null : uploadMessage(err));
        } finally {
            // Busy always clears, even when the screen lost focus mid-upload, so Generate is never left disabled.
            setBusy(null); setProgress(null);
        }
    }

    // Library creations picked in the Add files picker join what the form already holds; nothing is uploaded for them.
    async function attachLibrary(picks: LibraryPick[]) {
        setChoosingLibrary(false);
        const valid = begin();
        setError(null);
        setOffer(null);
        setBusy('library');
        try {
            await place([], picks, valid);
        } catch (err) {
            if (valid()) setError(isConsentDeclined(err) ? null : uploadMessage(err));
        } finally {
            // Busy always clears, even when the screen lost focus mid-upload, so Generate is never left disabled.
            setBusy(null); setProgress(null);
        }
    }

    // Only the person's tap on "Switch to <model>" sets `switchModel`: attaching on its own never changes the model.
    async function switchTo(chosen: SwitchOffer) {
        const valid = begin();
        setError(null);
        setBusy('files');
        try {
            await place(chosen.files, chosen.library, valid, chosen.model);
        } catch (err) {
            if (valid()) setError(isConsentDeclined(err) ? null : uploadMessage(err));
        } finally {
            setBusy(null); setProgress(null);
        }
    }

    async function place(files: PickedFile[], library: readonly LibraryPick[], valid: () => boolean, switchModel?: CatalogModel) {
        const picked: Picked[] = [];
        const problems: string[] = [];
        for (const file of files) {
            const kind = kindOfMime(file.mimeType);
            const checked = kind ? checkPicked(kind, file) : null;
            if (kind && checked?.ok) picked.push({ kind, file, contentType: checked.contentType });
            else problems.push(kind && checked && !checked.ok ? pickedProblem(checked.error, kind) : t('attachFromDevice.useJPEGPNGorWebPpicturesMP4'));
        }
        const openForm = !!current && !!onPlaced && !switchModel;
        const items: ({ kind: SlotKind; ref: GenerationReference } | Picked)[] = [
            // On an open form the references already there stay in their own slots; only new files are placed.
            ...(openForm ? [] : uniqueReferences(references).map(ref => ({ kind: referenceKind(ref), ref }))),
            ...library.map(pick => ({ kind: pick.kind, ref: { origin: 'asset' as const, slot: pick.kind as SlotName, asset_id: pick.jobId } })),
            ...picked,
        ];
        // The open model stays: files that it has no slot for are refused rather than moved to another model.
        const catalog = switchModel ? [switchModel] : current ? [current] : await fetchCatalog();
        if (!valid()) return;
        const plan = openForm && current ? planOpenForm(current, items, references.map(ref => ({ slot: ref.slot, kind: referenceKind(ref) }))) : planAttachments(catalog, current, items);
        if (switchModel && (!plan || plan.model.id !== switchModel.id || plan.unused.length)) {
            setError(t('attachFromDevice.nomodeltakesthosefilesrightnow'));
            return;
        }
        if (current && !switchModel && plan && plan.model.id !== current.id) {
            setOffer({ model: plan.model, files, library });
            return;
        }
        if (!plan || (openForm && plan.unused.length)) {
            // Say which model is open and which one takes the files; the switch itself is the person's tap.
            const other = current && !switchModel && !problems.length ? planAttachments(await fetchCatalog(), current, [
                ...(openForm ? uniqueReferences(references).map(ref => ({ kind: referenceKind(ref), ref })) : []), ...items,
            ]) : null;
            if (!valid()) return;
            // The open model has a slot of that kind but it is full: switching would not be the honest advice, so say what was left out.
            const hasSlot = !!current && slotsFor(current).some(slot => items.some(item => item.kind === slot.kind));
            if (current && other && other.model.id !== current.id && !other.unused.length && (!hasSlot || items.some(item => !slotsFor(current).some(slot => slot.kind === item.kind)))) { setOffer({ model: other.model, files, library }); return; }
            if (!plan) {
                setError(problems[0] ?? (hasSlot ? plural('attachFromDevice.skippedFiles', items.length) : t('attachFromDevice.nomodeltakesthosefilesrightnow')));
                return;
            }
        }
        const merged: GenerationReference[] = [];
        const abort = new AbortController();
        let done = 0;
        for (const { slot, item } of plan.assignments) {
            if (!valid()) { abort.abort(); return; }
            if ('ref' in item) merged.push({ ...item.ref, slot });
            else {
                setProgress(t('attachFromDevice.uploadingof', { value1: ++done, value2: picked.length }));
                const key = await uploadSource(api, item.file, item.contentType, () => {}, abort.signal);
                if (!valid()) return;
                if (item.kind !== 'audio' && typeof rememberUploadPreview === 'function') rememberUploadPreview(key, item.file.uri);
                merged.push({ origin: 'upload', slot, key });
            }
        }
        if (!valid()) return;
        if (current && onPlaced && !switchModel) {
            onPlaced(merged);
            if (plan.unused.length + problems.length > 0) setError(problems[0] ?? plural('attachFromDevice.skippedFiles', plan.unused.length));
            return;
        }
        const moved = plan.assignments.filter(a => 'ref' in a.item && a.slot !== a.item.ref.slot).length;
        const route = createHandoff(plan.model, carry ?? {}, settings, merged, { ...previous, rightsConfirmed: false }, plan.unused.length + problems.length, !!current && plan.model.id !== current.id, moved);
        setOffer(null);
        if (onOpen) onOpen(route); else router.setParams(route.params);
    }

    // acceptedSettings carries the supported count and resets the target tier.
    const target = offer?.model;
    const imageOffer = !!target?.modality && kindOf(target.modality) === 'image';
    const checkingPrice = imageOffer && freeMap === null;
    const count = imageOffer ? imageCount(target, settings?.opts.count ?? 1) : 1;
    const total = imageOffer && freeMap
        ? batchCost(estimateCredits(target, null, resolveTier(optionsFor(target), null)),
            count, freeLeftFor(freeMap, target.id))
        : null;
    const price = total === null ? null : count > 1
        ? total === 0 ? t('attachFromDevice.batchFree', { count }) : t('attachFromDevice.batchTotal', { count, total })
        : total === 0 ? t('library.costFree') : t('app.create.cost', { count: String(total) });
    const switchLabel = offer ? t('attachFromDevice.switchTo', { value1: offer.model.name }) : '';
    return (
        <View style={styles.box}>
            <Text variant="bodyStrong" tone="primary" style={styles.label}>{t('attachFromDevice.attachfromdevice')}</Text>
            <Text variant="footnote" tone="tertiary" style={styles.hint}>{t('attachFromDevice.pickseveralpicturesvideosoraudiofiles')}</Text>
            <View style={styles.row}>
                {(['photos', 'files'] as const).map((source) => (
                    <Button variant="secondary" containerStyle={styles.grow} key={source} accessibilityRole="button" accessibilityLabel={rawText(source === 'photos' ? t('attachFromDevice.attachpicturesandvideosfromPhotos') : t('attachFromDevice.attachfilesfromFiles'))} accessibilityState={{ disabled: busy !== null || blocked }} disabled={busy !== null || blocked} onPress={() => void attach(source)} icon="paperclip" label={source === 'photos' ? t('attachFromDevice.photosvideos') : t('attachFromDevice.files')} loading={busy === source} />
                ))}
                <Button variant="secondary" containerStyle={styles.grow} accessibilityRole="button" accessibilityLabel={rawText(t('libsrc.choose'))} accessibilityState={{ disabled: busy !== null || blocked }} disabled={busy !== null || blocked} onPress={() => setChoosingLibrary(true)} label={t('libsrc.title')} loading={busy === 'library'} />
            </View>
            {choosingLibrary ? <LibraryMultiPicker api={api} capacity={attachCapacity(current)} onConfirm={(picks) => void attachLibrary(picks)} onClose={() => setChoosingLibrary(false)} /> : null}
            {progress ? <Text variant="footnote" tone="tertiary" accessibilityLiveRegion="polite" style={styles.hint}>{progress}</Text> : null}
            {offer && current ? (
                <View style={styles.offer} ref={notice} onLayout={revealNotice}>
                    <Text variant="body" accessibilityLiveRegion="polite">{t('attachFromDevice.modelTakesNoFiles', { value1: current.name, value2: offer.model.name })}</Text>
                    {checkingPrice ? <Text variant="footnote">{t('editorSpeech.quoting')}</Text> : null}
                    {price ? <Text variant="bodyStrong">{price}</Text> : null}
                    {offer.model.id === 'seedance-2.0-reference' ? <Text variant="footnote" tone="tertiary">{t('app.create.referenceLikenessNotice')}</Text> : null}
                    <Button variant="secondary" accessibilityRole="button" disabled={busy !== null || blocked || checkingPrice} onPress={() => void switchTo(offer)} label={switchLabel}
                        accessibilityLabel={price ? `${switchLabel}, ${price}` : switchLabel} />
                    <PendingMedia offer={offer} api={api} />
                    <Button variant="tertiary" accessibilityRole="button" disabled={busy !== null || blocked} onPress={() => { setOffer(null); setError(null); }} label={t('cinema.creatorWorkspace.cancel')} />
                </View>
            ) : null}
            {error ? <View ref={offer ? undefined : notice} onLayout={offer ? undefined : revealNotice}>
                <Text variant="body" tone="danger" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>
                {!offer && <Button variant="tertiary" label={t('common.close')} onPress={() => setError(null)} />}
            </View> : null}
        </View>
    );
}

const sheets = themedStyles((p) => ({

    grow: { flexGrow: 1, flexBasis: 132, minHeight: 48 },
    unavailable: { maxWidth: 150 },
    preview: { width: 88, height: 88, borderRadius: ds.radius.sm, overflow: 'hidden' },
    box: { gap: ds.space.sm },
    label: { color: p.textPrimary, },
    hint: { color: p.textTertiary, },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    error: { color: p.danger },
    offer: { gap: ds.space.sm },
}));

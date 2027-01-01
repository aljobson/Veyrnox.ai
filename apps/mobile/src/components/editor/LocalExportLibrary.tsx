import { useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import type { ApiClient } from '../../lib/api';
import { libraryRefusal, saveExportToLibrary, type LibrarySaveResult } from '../../lib/editorLibrarySave';
import { t } from '../../lib/i18n';
import { fetchRenders } from '../../lib/libraryFiles';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { studioColors as colors } from '../../theme';
import { Button, Text } from '../ui';

type ExportFile = { readonly artifactId: string; readonly uri: string; readonly size: number; readonly videoCodec?: string };
type Step = { readonly id: string; readonly share: number | null; readonly result?: LibrarySaveResult };
export type LibrarySave = { /** Whether the Library takes files now. No answer counts as no. */ readonly offered: boolean; readonly saving: boolean; readonly step: Step | null;
    /** Says why on screen when the Library cannot take this file. */ refuses(file: ExportFile): boolean;
    save(file: ExportFile): Promise<boolean>; stop(): void };

/** The private Library copy of one finished video (ADR-0089 amendment 1). Leaving the file, or the sheet going away, stops it. */
export function useLibrarySave(api: Pick<ApiClient, 'request'>, file: ExportFile | null, name: string, visible: boolean): LibrarySave {
    const [offered, setOffered] = useState(false), [latest, setStep] = useState<Step | null>(null);
    const running = useRef<AbortController | null>(null), id = file?.artifactId ?? null;
    useEffect(() => {
        if (!id) return;
        return () => { running.current?.abort(); setOffered(false); };
    }, [api, id]);
    // Asked again each time the sheet opens, so one lost answer does not hide the button for good.
    useEffect(() => {
        if (!id || !visible) return;
        let live = true;
        fetchRenders(api as ApiClient).then(({ enabled }) => { if (live) setOffered(enabled); }, () => undefined);
        return () => { live = false; };
    }, [api, id, visible]);
    const save = async (target: ExportFile): Promise<boolean> => {
        if (running.current) return false;
        const stop = new AbortController(); running.current = stop;
        setStep({ id: target.artifactId, share: null });
        const result = await saveExportToLibrary(api, { id: target.artifactId, uri: target.uri, size: target.size, label: name, rightsConfirmed: true },
            { onProgress: share => { if (!stop.signal.aborted) setStep({ id: target.artifactId, share }); }, signal: stop.signal });
        running.current = null;
        setStep(result === 'cancelled' ? null : { id: target.artifactId, share: null, result });
        return result === 'saved';
    };
    const refuses = (target: ExportFile) => {
        const result = libraryRefusal(target);
        if (result) setStep({ id: target.artifactId, share: null, result });
        return result !== null;
    };
    const step = latest && latest.id === id ? latest : null;
    return { offered, saving: step !== null && !step.result, step, refuses, save, stop: () => running.current?.abort() };
}

/** The website asks for the same yes before a file leaves the device. */
export function confirmLibrarySave(onYes: () => void): void {
    Alert.alert(t('editorLibrarySave.ask'), `${t('editorLibrarySave.about')}\n\n${t('form.sourceRights')}`, [
        { text: t('editorScenes.cancel'), style: 'cancel' }, { text: t('editorLibrarySave.agree'), onPress: onYes }]);
}

export function LibrarySaveStatus({ library: { saving, step, stop } }: { readonly library: LibrarySave }) {
    const line = !step || step.result === 'cancelled' ? null : step.result ? t(`editorLibrarySave.${step.result}`)
        : step.share === null ? t('editorLibrarySave.checking') : t('editorLibrarySave.saving', { percent: Math.round(step.share * 100) });
    useAnnouncement(step?.share == null ? line : null);
    if (!step) return null;
    return <View style={styles.status}>
        <Text variant="body" accessibilityLiveRegion="polite" style={[styles.line, !saving && step.result !== 'saved' && styles.problem]}>{line}</Text>
        {saving ? <><Text variant="footnote" style={styles.line}>{t('editorLocalExport.keepOpen')}</Text>
            <Button label={t('editorScenes.cancel')} icon="close" variant="secondary" size="md" onPress={stop} /></> : null}
    </View>;
}

const styles = { status: { gap: 8 }, line: { color: colors.text, textAlign: 'center' as const }, problem: { color: colors.danger } };

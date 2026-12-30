import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { editorFilterPreset, filterChoice, FILTER_STRENGTH_STEP, type FilterChoice, type FilterPreset } from '../../lib/editorFilterPresets';
import type { Clip } from '../../lib/nativeEditorModel';
import { studioColors as colors, fonts, type } from '../../theme';
import type { Look } from '../../lib/editorLookShare';
import { useAnnouncement } from '../../lib/useAnnouncement';
import type { LookActions } from './tools/useLookActions';
import { Slider } from './tools/Slider';
import { t } from '../../lib/i18n';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';

const PRESETS: readonly { id: FilterPreset; nameKey: 'editorParity.none' | 'editorParity.natural' | 'editorParity.warm' | 'editorParity.crisp' | 'editorParity.mono'; swatch: string }[] = [
    { id: 'none', nameKey: 'editorParity.none', swatch: '#303034' }, { id: 'natural', nameKey: 'editorParity.natural', swatch: '#8fa78a' },
    { id: 'warm', nameKey: 'editorParity.warm', swatch: '#c78655' }, { id: 'crisp', nameKey: 'editorParity.crisp', swatch: '#77a3b7' }, { id: 'mono', nameKey: 'editorParity.mono', swatch: '#8b8b8d' },
];

export function EditorFiltersSheet({ visible, clip, actions, severalClips, onClose, onPatch }: { visible: boolean; clip: Clip | null; actions: LookActions; severalClips: boolean; onClose(): void; onPatch(patch: Partial<Clip>): void }) {
    const reducedMotion = useReducedMotionResolved();
    const insets = useOptionalSafeAreaInsets();
    // The clip says which filter it has, so a paste, an undo or another clip is always shown as it is.
    const [last, setLast] = useState<FilterChoice & { clipId?: string }>(), choice = filterChoice(clip?.filter, last?.clipId === clip?.id ? last : undefined), strength = choice?.strength ?? 1;
    const [copied, setCopied] = useState<Look | null>(null), [note, setNote] = useState<string | null>(null);
    useAnnouncement(visible ? note : null, { everywhere: true });
    const close = () => { setNote(null); setLast(undefined); onClose(); };
    // A refusal is explained in the editor behind this sheet, so the sheet gets out of the way.
    const report = (done: boolean, message: string) => { if (done) setNote(message); else close(); };
    const apply = (id: FilterPreset, nextStrength: number) => { setLast({ id, strength: nextStrength, clipId: clip?.id }); onPatch({ filter: editorFilterPreset(id, nextStrength) }); };
    return <Modal visible={visible} transparent animationType={modalAnimationType(reducedMotion, 'slide')} onRequestClose={close} accessibilityViewIsModal>
        <Pressable accessible={false} accessibilityRole="button" style={styles.backdrop} onPress={close} />
        <View style={[styles.sheet, {
            paddingBottom: Math.max(24, (insets?.bottom ?? 0) + 14),
            paddingLeft: Math.max(18, (insets?.left ?? 0) + 12),
            paddingRight: Math.max(18, (insets?.right ?? 0) + 12),
        }]}>
            <View style={styles.grabber} /><View style={styles.header}><Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.closeFilters')} onPress={close} style={styles.close}><Text style={styles.closeText}>{t('common.close')}</Text></Pressable><Text accessibilityRole="header" style={styles.title}>{t('editorParity.filters')}</Text></View>
            {clip ? <><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presets}>{PRESETS.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={t('editorParity.filterLabel', { name: t(item.nameKey) })} accessibilityState={{ selected: choice?.id === item.id }} onPress={() => apply(item.id, strength || 1)} style={styles.preset}><View style={[styles.preview, { backgroundColor: item.swatch }, choice?.id === item.id && styles.previewSelected]} /><Text style={[styles.presetText, choice?.id === item.id && styles.presetTextSelected]}>{t(item.nameKey)}</Text></Pressable>)}</ScrollView>
                <Slider inModal label={t('editorParity.intensity')} value={strength} min={0} max={1} step={FILTER_STRENGTH_STEP} disabled={!choice || choice.id === 'none'} format={value => `${Math.round(value * 100)}%`} onChange={value => { if (choice) apply(choice.id, value); }} />
                <View style={styles.looks}>
                    <LookButton label={t('editorLook.copy')} onPress={() => { const look = actions.copyLook(); if (look) { setCopied(look); setNote(t('editorLook.copied')); } }} />
                    <LookButton label={t('editorLook.paste')} disabled={!copied} onPress={() => { if (!copied) return; const done = actions.pasteLook(copied); if (done) setLast(undefined); report(done, t('editorLook.pasted')); }} />
                    <LookButton label={t('editorLook.applyAll')} disabled={!severalClips} onPress={() => report(actions.lookToAll(), t('editorLook.appliedAll'))} />
                </View>
                <Text style={styles.note}>{note ?? t('editorLook.preview')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t('editorSimple.done')} onPress={close} style={styles.primary}><Text style={styles.primaryText}>{t('editorSimple.done')}</Text></Pressable></>
                : <View style={styles.empty}><Text style={styles.emptyTitle}>{t('editorParity.selectVideoClip')}</Text><Text style={styles.emptyBody}>{t('editorParity.selectVideoClipFilterHelp')}</Text></View>}
        </View>
    </Modal>;
}

function LookButton({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress(): void }) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
        style={({ pressed }) => [styles.look, disabled && styles.lookDisabled, pressed && styles.lookPressed]}><Text style={styles.lookText}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
    looks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, look: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#303034' },
    lookDisabled: { opacity: 0.4 }, lookPressed: { opacity: 0.65 }, lookText: { color: colors.text, fontSize: 15, fontWeight: '700' },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,.58)' }, sheet: { gap: 18, paddingHorizontal: 20, paddingTop: 10, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: '#303034', backgroundColor: '#1a1a1c' },
    grabber: { width: 42, height: 5, alignSelf: 'center', borderRadius: 3, backgroundColor: '#c7c3d4' }, header: { minHeight: 48, alignItems: 'center', justifyContent: 'center' }, close: { position: 'absolute', start: 0, minWidth: 60, minHeight: 44, justifyContent: 'center' }, closeText: { color: colors.accent, fontSize: 16, fontWeight: '700' }, title: { color: colors.text, fontFamily: fonts.display, fontSize: 20 },
    presets: { gap: 14, paddingEnd: 10 }, preset: { width: 74, alignItems: 'center', gap: 7 }, preview: { width: 66, height: 82, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' }, previewSelected: { borderColor: colors.accent }, presetText: { color: colors.body, fontSize: 13, fontWeight: '700' }, presetTextSelected: { color: colors.accent },
    primary: { minHeight: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29, backgroundColor: colors.accent }, primaryText: { color: colors.accentInk, fontSize: 18, fontWeight: '900' },
    note: { ...type.body, color: colors.body },
    empty: { gap: 6, padding: 18, borderRadius: 18, backgroundColor: '#232326' }, emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' }, emptyBody: { color: colors.muted, fontSize: 14, textAlign: 'center' },
});

import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { editorFilterPreset, FILTER_STRENGTH_STEP, type FilterPreset } from '../../lib/editorFilterPresets';
import type { Clip } from '../../lib/nativeEditorModel';
import { studioColors as colors, fonts, type } from '../../theme';
import { Slider } from './tools/Slider';
import { t } from '../../lib/i18n';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';

const PRESETS: readonly { id: FilterPreset; nameKey: 'editorParity.none' | 'editorParity.natural' | 'editorParity.warm' | 'editorParity.crisp' | 'editorParity.mono'; swatch: string }[] = [
    { id: 'none', nameKey: 'editorParity.none', swatch: '#303034' }, { id: 'natural', nameKey: 'editorParity.natural', swatch: '#8fa78a' },
    { id: 'warm', nameKey: 'editorParity.warm', swatch: '#c78655' }, { id: 'crisp', nameKey: 'editorParity.crisp', swatch: '#77a3b7' }, { id: 'mono', nameKey: 'editorParity.mono', swatch: '#8b8b8d' },
];

export function EditorFiltersSheet({ visible, clip, onClose, onPatch }: { visible: boolean; clip: Clip | null; onClose(): void; onPatch(patch: Partial<Clip>): void }) {
    const reducedMotion = useReducedMotionResolved();
    const insets = useOptionalSafeAreaInsets();
    const [preset, setPreset] = useState<FilterPreset>('none'), [strength, setStrength] = useState(1);
    const apply = (nextPreset = preset, nextStrength = strength) => onPatch({ filter: editorFilterPreset(nextPreset, nextStrength) });
    return <Modal visible={visible} transparent animationType={modalAnimationType(reducedMotion, 'slide')} onRequestClose={onClose} accessibilityViewIsModal>
        <Pressable accessible={false} accessibilityRole="button" style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, {
            paddingBottom: Math.max(24, (insets?.bottom ?? 0) + 14),
            paddingLeft: Math.max(18, (insets?.left ?? 0) + 12),
            paddingRight: Math.max(18, (insets?.right ?? 0) + 12),
        }]}>
            <View style={styles.grabber} /><View style={styles.header}><Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.closeFilters')} onPress={onClose} style={styles.close}><Text style={styles.closeText}>{t('common.close')}</Text></Pressable><Text accessibilityRole="header" style={styles.title}>{t('editorParity.filters')}</Text></View>
            {clip ? <><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presets}>{PRESETS.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={t('editorParity.filterLabel', { name: t(item.nameKey) })} accessibilityState={{ selected: preset === item.id }} onPress={() => { setPreset(item.id); apply(item.id, strength); }} style={styles.preset}><View style={[styles.preview, { backgroundColor: item.swatch }, preset === item.id && styles.previewSelected]} /><Text style={[styles.presetText, preset === item.id && styles.presetTextSelected]}>{t(item.nameKey)}</Text></Pressable>)}</ScrollView>
                <Slider inModal label={t('editorParity.intensity')} value={strength} min={0} max={1} step={FILTER_STRENGTH_STEP} disabled={preset === 'none'} format={value => `${Math.round(value * 100)}%`} onChange={value => { setStrength(value); apply(preset, value); }} />
                <Text style={styles.note}>{t('editorLook.preview')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t('editorSimple.done')} onPress={onClose} style={styles.primary}><Text style={styles.primaryText}>{t('editorSimple.done')}</Text></Pressable></>
                : <View style={styles.empty}><Text style={styles.emptyTitle}>{t('editorParity.selectVideoClip')}</Text><Text style={styles.emptyBody}>{t('editorParity.selectVideoClipFilterHelp')}</Text></View>}
        </View>
    </Modal>;
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,.58)' }, sheet: { gap: 18, paddingHorizontal: 20, paddingTop: 10, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: '#303034', backgroundColor: '#1a1a1c' },
    grabber: { width: 42, height: 5, alignSelf: 'center', borderRadius: 3, backgroundColor: '#c7c3d4' }, header: { minHeight: 48, alignItems: 'center', justifyContent: 'center' }, close: { position: 'absolute', start: 0, minWidth: 60, minHeight: 44, justifyContent: 'center' }, closeText: { color: colors.accent, fontSize: 16, fontWeight: '700' }, title: { color: colors.text, fontFamily: fonts.display, fontSize: 20 },
    presets: { gap: 14, paddingEnd: 10 }, preset: { width: 74, alignItems: 'center', gap: 7 }, preview: { width: 66, height: 82, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' }, previewSelected: { borderColor: colors.accent }, presetText: { color: colors.body, fontSize: 13, fontWeight: '700' }, presetTextSelected: { color: colors.accent },
    primary: { minHeight: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29, backgroundColor: colors.accent }, primaryText: { color: colors.accentInk, fontSize: 18, fontWeight: '900' },
    note: { ...type.body, color: colors.body },
    empty: { gap: 6, padding: 18, borderRadius: 18, backgroundColor: '#232326' }, emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' }, emptyBody: { color: colors.muted, fontSize: 14, textAlign: 'center' },
});

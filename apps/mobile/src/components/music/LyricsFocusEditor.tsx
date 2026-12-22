import { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { Button, Text, TextField } from '../ui';
import { t } from '../../lib/i18n';
import { musicWritingReferences, type MusicWritingReferences } from '../../lib/music/musicWriting';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';
export type LyricSelection = { start: number; end: number };
export const LYRIC_LABELS = ['[Intro]', '[Verse]', '[Pre-Chorus]', '[Chorus]', '[Bridge]', '[Instrumental]', '[Outro]'] as const;
export function insertLyricsLabel(value: string, label: string, max: number, selection?: LyricSelection) {
    const start = Math.max(0, Math.min(value.length, selection?.start ?? value.length));
    const end = Math.max(start, Math.min(value.length, selection?.end ?? value.length));
    const insert = `${start && value[start - 1] !== '\n' ? '\n' : ''}${label}\n`;
    const next = value.slice(0, start) + insert + value.slice(end);
    return next.length <= max ? { value: next, selection: { start: start + insert.length, end: start + insert.length } } : null;
}
/** Full-screen writing space for the same lyrics value. Rhyme hints are a fixed local list: no network, no credits. */
export function LyricsFocusEditor({ open, onClose, value, max, onChange, selection, onSelectionChange }: {
    open: boolean; onClose: () => void; value: string; max: number; onChange: (value: string) => void;
    selection?: LyricSelection; onSelectionChange: (selection: LyricSelection) => void;
}) {
    const reducedMotion = useReducedMotionResolved();
    const [references, setReferences] = useState<MusicWritingReferences | null>(null);
    const close = () => { setReferences(null); onClose(); };
    return <Modal visible={open} animationType={modalAnimationType(reducedMotion, 'slide')} presentationStyle="pageSheet" onRequestClose={close}>
        {open ? <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <View style={{ flex: 1, gap: 4 }}>
                    <Text variant="title2" accessibilityRole="header">{t('music.lyricTools.focus')}</Text>
                    <Text tone="secondary">{t('music.lyricTools.focusHelp')}</Text>
                </View>
                <Button variant="secondary" size="sm" label={t('music.lyricTools.done')} onPress={close} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {LYRIC_LABELS.map(label => <Button key={label} variant="secondary" size="sm" label={label} onPress={() => {
                    const next = insertLyricsLabel(value, label, max, selection);
                    if (next) { onChange(next.value); onSelectionChange(next.selection); }
                }} />)}
            </View>
            <Button variant="secondary" label={t('music.lyricTools.findReferences')}
                onPress={() => setReferences(musicWritingReferences(value, selection?.start, selection?.end))} />
            <Text accessibilityLiveRegion="polite" tone={references?.anchor ? 'primary' : 'secondary'}>{references
                ? references.anchor ? t('music.lyricTools.referenceWord', { word: references.anchor }) : t('music.lyricTools.noAnchor') : ''}</Text>
            {references?.anchor ? <View style={{ gap: 6 }}>
                <Text tone="secondary">{references.rhymes.length ? t('music.lyricTools.rhymes', { list: references.rhymes.join(' · ') }) : t('music.lyricTools.noRhymes')}</Text>
                {references.lineStarters.map(line => <Text key={line} tone="secondary">{line}</Text>)}
            </View> : null}
            <TextField label={t('music.lyricTools.focusField')} multiline value={value} maxLength={max} onChangeText={onChange}
                selection={selection} onSelectionChange={event => onSelectionChange(event.nativeEvent.selection)} style={{ minHeight: 320 }} />
            <Text>{t('music.create.counter', { count: value.length, max })}</Text>
        </ScrollView> : null}
    </Modal>;
}

import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, Switch, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import type { BestCutPauses, BestCutPreset } from '../../lib/bestCutPlan';
import type { BestCutSettings as Settings } from '../../lib/bestCutSettings';
import { copyText } from '../../lib/clipboard';
import { rawText, t } from '../../lib/i18n';
import type { Timeline } from '../../lib/nativeEditorModel';
import { studioColors as colors } from '../../theme';
import { Button, Chip, Icon, Text } from '../ui';
import { scheduleIntroFocus } from '../introFocus';
import { BestCutSettings } from './BestCutSettings';
import { styles } from './bestCutStyles';
import { Slider } from './tools/Slider';

/** Everything a person can choose before a Best Cut. `videos` is how many videos to make from the recording. */
export type BestCutSetup = {
    script: string; notes: string; preset: BestCutPreset; pauses: BestCutPauses; shape: Timeline['aspect']; musicVideo: boolean; videos: number;
};
export type BestCutField = 'script' | 'notes';
const LIMITS: Record<BestCutField, number> = { script: 20_000, notes: 2_000 };
const PRESETS = ['balanced', 'vlog', 'educational', 'punchy', 'steps'] as const;
const PAUSES = ['snappy', 'natural', 'relaxed'] as const;
const SHAPES = ['source', '9:16', '16:9', '1:1', '4:5'] as const;
const MAX_VIDEOS = 5;

/** The second page of Best Cut: optional words first, then one card for each choice. */
export function BestCutSetupPage({ setup, onChange, openFields, onOpenField, locked, onSettingsChange }: {
    setup: BestCutSetup; onChange(patch: Partial<BestCutSetup>): void; openFields: readonly BestCutField[]; onOpenField(field: BestCutField): void;
    locked: boolean; onSettingsChange(value: Settings): void;
}) {
    // The link that opened this page is gone, so a screen reader starts again at the title.
    const title = useRef<ComponentRef<typeof View>>(null);
    useEffect(() => scheduleIntroFocus(title), []);
    const shown = (field: BestCutField) => openFields.includes(field) || !!setup[field];
    const closed = (['script', 'notes'] as const).filter(field => !shown(field));
    return <>
        <View style={styles.heroCopy}>
            <View ref={title} accessible accessibilityRole="header" accessibilityLabel={rawText(t('bestCut.setupTitle'))}><Text variant="title1" style={styles.centred}>{t('bestCut.setupTitle')}</Text></View>
            <Text tone="secondary" style={styles.centred}>{t('bestCut.setupHint')}</Text>
        </View>
        {shown('script') ? <WordsField field="script" value={setup.script} locked={locked} onChange={script => onChange({ script })} /> : null}
        {shown('notes') ? <WordsField field="notes" value={setup.notes} locked={locked} onChange={notes => onChange({ notes })} /> : null}
        {closed.length ? <View style={styles.sources}>
            {closed.map(field => <AddWords key={field} field={field} style={styles.addField} onPress={() => onOpenField(field)} />)}
        </View> : null}

        <View style={styles.card}>
            <Text variant="bodyStrong">{t('editorParity.editingStyle')}</Text>
            <View style={styles.options}>{PRESETS.map(preset => <Chip key={preset} disabled={locked} label={t(`bestCut.${preset}`)} selected={preset === setup.preset} onPress={() => onChange({ preset })} />)}</View>
        </View>
        <SwitchCard label={t('editorParity.musicVideo')} help={t('editorParity.musicVideoDescription')} value={setup.musicVideo} locked={locked} onChange={musicVideo => onChange({ musicVideo })} />
        {/* One choice shown twice, as the switch explains it and the slider says how many: they always move together. */}
        <SwitchCard label={t('editorParity.multipleReels')} help={t('editorParity.multipleReelsDescription')} value={setup.videos > 1} locked={locked} onChange={on => onChange({ videos: on ? 2 : 1 })} />
        <View style={styles.card}>
            <Slider inModal label={t('editorParity.videosFromRecording')} min={1} max={MAX_VIDEOS} step={1} value={setup.videos} disabled={locked} format={String} onChange={videos => onChange({ videos })} />
        </View>
        <View style={styles.card}>
            <Text variant="bodyStrong">{t('editorParity.videoShape')}</Text>
            <View style={styles.options}>{SHAPES.map(shape => <Chip key={shape} disabled={locked} label={shape === 'source' ? t('editorParity.original') : shape} selected={setup.shape === shape} onPress={() => onChange({ shape })} />)}</View>
            <Text variant="caption" tone="secondary">{t('editorParity.shapeAppliedHelp')}</Text>
        </View>
        {/* A music video keeps whole performances, so pauses, speech language and captions have no effect there. */}
        {setup.musicVideo ? null : <>
            <View style={styles.card}>
                <Slider inModal label={t('editorParity.pausesBetweenCuts')} min={0} max={PAUSES.length - 1} step={1} value={PAUSES.indexOf(setup.pauses)} disabled={locked}
                    format={value => t(`editorParity.${PAUSES[Math.round(value)]}`)} onChange={value => onChange({ pauses: PAUSES[Math.round(value)] })} />
            </View>
            <View style={styles.card}><BestCutSettings disabled={locked} showTitle={false} onChange={onSettingsChange} /></View>
        </>}
    </>;
}

/** `added` ticks the link once its words are written. */
export function AddWords({ field, added = false, style, onPress }: { field: BestCutField; added?: boolean; style: object; onPress(): void }) {
    const label = t(field === 'script' ? 'bestCut.addScript' : 'editorParity.addNotes');
    return <Pressable accessibilityRole="button" accessibilityLabel={rawText(added ? t(`bestCut.${field}`) : label)} accessibilityState={{ selected: added }} onPress={onPress} style={({ pressed }) => [style, pressed && styles.pressed]}>
        <Icon name={added ? 'check' : field === 'script' ? 'listChecks' : 'chatText'} size={20} tint={colors.accent} /><Text variant="bodyStrong" tone="accent">{added ? t(`bestCut.${field}`) : label}</Text>
    </Pressable>;
}

function WordsField({ field, value, locked, onChange }: { field: BestCutField; value: string; locked: boolean; onChange(value: string): void }) {
    const [pasteFailed, setPasteFailed] = useState(false);
    const limit = LIMITS[field], label = t(`bestCut.${field}`);
    const paste = async () => {
        try {
            const words = await Clipboard.getStringAsync();
            setPasteFailed(!words);
            if (words) onChange((value ? `${value}\n${words}` : words).slice(0, limit));
        } catch { setPasteFailed(true); }
    };
    return <View style={styles.card}>
        <View style={styles.heading}>
            <Text variant="bodyStrong" style={styles.shrink}>{label}</Text>
            {value ? <Button size="sm" variant="tertiary" icon="copy" label={t('editor.copy')} onPress={() => void copyText(value)} /> : null}
            <Button size="sm" variant="tertiary" icon="paste" label={t('bestCut.paste')} disabled={locked} onPress={() => void paste()} />
        </View>
        <TextInput multiline editable={!locked} accessibilityLabel={label} placeholder={t(field === 'script' ? 'editorParity.scriptPlaceholder' : 'editorParity.notesPlaceholder')}
            placeholderTextColor={colors.muted} style={styles.input} value={value} onChangeText={onChange} maxLength={limit} />
        <Text variant="caption" tone="secondary" style={{ textAlign: 'right' }}>{`${value.length}/${limit}`}</Text>
        {pasteFailed ? <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">{t('bestCut.pasteEmpty')}</Text> : null}
        {field === 'notes' ? <Text variant="caption" tone="secondary">{t('bestCut.localNotes')}</Text> : null}
    </View>;
}

function SwitchCard({ label, help, value, locked, onChange }: { label: string; help: string; value: boolean; locked: boolean; onChange(value: boolean): void }) {
    return <View style={styles.card}><View style={styles.heading}>
        <View style={styles.shrink}><Text variant="bodyStrong">{label}</Text><Text variant="caption" tone="secondary">{help}</Text></View>
        <Switch accessibilityLabel={rawText(label)} disabled={locked} value={value} onValueChange={onChange} />
    </View></View>;
}

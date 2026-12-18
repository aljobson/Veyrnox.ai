import { StyleSheet, View, type TextStyle } from 'react-native';
import type { ReactNode } from 'react';
import { StrengthSlider } from '../StrengthSlider';
import { Button, Chip, SegmentedControl, Text, TextField } from '../ui';
import { t } from '../../lib/i18n';
import { modelCounterLimit } from '../../lib/music/createForm';
import { replaceMusicStyleText, splitMusicStyleDirection } from '../../lib/music/musicStyleDirection';
import type { MusicInputSnapshot, MusicModel, MusicSunoModel, MusicVocalGender } from '../../lib/music/types';
import { ds } from '../../theme';

const STYLE_KEYS = ['cinematic', 'electronic', 'indie', 'jazz', 'pop', 'rock'] as const;
const codePoints = (value: string) => Array.from(value);
export const capMusicText = (value: string, max: number): string => codePoints(value).slice(0, max).join('');
export function appendMusicStyle(value: string, addition: string, max: number): string {
    const parts = value.split(',').map(item => item.trim()).filter(Boolean);
    if (!parts.some(item => item.toLocaleLowerCase() === addition.toLocaleLowerCase())) parts.push(addition);
    return capMusicText(parts.join(', '), max);
}

function Counter({ value, max, overhead = 0 }: { value: string; max: number; overhead?: number }) {
    const base = codePoints(value).length;
    const count = base + (base > 0 ? overhead : 0);
    return <Text variant="caption" tone="tertiary" accessibilityLiveRegion="polite">
        {t('music.create.counter', { count, max })}
    </Text>;
}

function CountedField({ label, value, counted = value, max, overhead = 0, multiline, onChange, inputStyle }: {
    label: string; value: string; counted?: string; max: number; overhead?: number; multiline?: boolean; onChange: (value: string) => void;
    inputStyle?: TextStyle;
}) {
    const inputMax = Math.max(0, max - overhead);
    const editMax = Math.min(max, Math.max(inputMax, codePoints(value).length));
    return <View style={styles.field}>
        <TextField label={label} value={value} multiline={multiline} style={inputStyle} onChangeText={next => onChange(capMusicText(next, editMax))} />
        <Counter value={counted} max={max} overhead={overhead} />
    </View>;
}

/** `counted` is the whole text that is sent, with the Smart direction choices; the field shows only the person's words. */
function StyleField({ kind, value, counted, max, overhead = 0, applied, onChange }: {
    kind: 'style' | 'exclude'; value: string; counted?: string; max: number; overhead?: number; applied?: number; onChange: (value: string) => void;
}) {
    const label = t(kind === 'style' ? 'music.create.suno.style' : 'music.create.suno.exclude');
    const inputMax = Math.max(0, max - overhead);
    return <View style={styles.section}>
        <CountedField label={label} value={value} counted={counted} max={max} overhead={overhead} multiline onChange={onChange} />
        <Text variant="footnote" tone="secondary">{t('music.create.suno.selectStyles')}</Text>
        <View style={styles.row}>{STYLE_KEYS.map(key => {
            const style = t(`music.create.suno.style.${key}`);
            return <Chip key={key} label={style}
                onPress={() => onChange(appendMusicStyle(value, style, inputMax))} />;
        })}</View>
        {value ? <Button size="md" variant="tertiary" label={t('music.create.suno.clear')} onPress={() => onChange('')} /> : null}
        {kind === 'exclude' && Number.isSafeInteger(applied) ? <Text variant="footnote" tone="secondary">
            {t('music.create.suno.excludeNote', { count: applied! })}
        </Text> : null}
    </View>;
}

export function MusicSunoDuration({ value, bounds, onChange }: {
    value: number; bounds: { min: number; max: number }; onChange: (value: number) => void;
}) {
    const span = Math.max(1, bounds.max - bounds.min);
    return <StrengthSlider tone="surface" label={t('music.create.suno.duration')} value={(value - bounds.min) / span}
        displayValue={value} valueText={t('music.create.duration', { seconds: value })}
        valueRange={{ min: bounds.min, max: bounds.max, now: value }} step={1 / span}
        onChange={next => onChange(Math.round(bounds.min + next * (bounds.max - bounds.min)))} />;
}

/** The show… switches leave out a setting that the screen offers elsewhere. */
export function MusicSunoControls({ input, model, rights, onChange, onRights, showVocalGender = true, instrumentalRow, showLyrics = true, showModel = true, showDuration = true, showRights = true, styleOverhead = 0 }: {
    input: MusicInputSnapshot; model: MusicModel; rights: boolean;
    onChange: (patch: Partial<MusicInputSnapshot>) => void; onRights: (value: boolean) => void; showVocalGender?: boolean; showLyrics?: boolean; showModel?: boolean; showDuration?: boolean; showRights?: boolean; instrumentalRow?: ReactNode; styleOverhead?: number;
}) {
    const titleMax = modelCounterLimit(model, 'title')!;
    const lyricsMax = modelCounterLimit(model, 'lyrics')!;
    const stylesMax = modelCounterLimit(model, 'styles')!;
    const excludeMax = modelCounterLimit(model, 'exclude_styles')!;
    const models = model.controls.suno_model ?? [];
    const modelLabels = model.controls.suno_model_labels ?? {};
    const genders = model.controls.vocal_gender ?? [];
    const variety = Array.isArray(model.controls.variety) ? model.controls.variety : [];
    const duration = model.controls.duration_seconds;
    const styleBounds = model.limits?.style_weight;
    const weirdBounds = model.limits?.weirdness;
    const styleWeight = input.styleInfluence / 100;
    return <View style={styles.section}>
        <CountedField label={t('music.create.songTitle')} value={input.title} max={titleMax} onChange={title => onChange({ title })} />
        {instrumentalRow}
        {showLyrics && !input.instrumental ? <CountedField label={t('music.create.lyrics')} value={input.lyrics} max={lyricsMax} multiline inputStyle={styles.lyrics} onChange={lyrics => onChange({ lyrics })} /> : null}
        <StyleField kind="style" value={splitMusicStyleDirection(input.styles).text} counted={input.styles} max={stylesMax} overhead={styleOverhead}
            onChange={text => onChange({ styles: replaceMusicStyleText(input.styles, text, Math.min(stylesMax, Math.max(Math.max(0, stylesMax - styleOverhead), codePoints(input.styles).length))) })} />
        <StyleField kind="exclude" value={input.excludeStyles} max={excludeMax} applied={model.counters?.exclude_styles.applied}
            onChange={excludeStyles => onChange({ excludeStyles })} />
        {showModel ? <View style={styles.field}>
            <Text variant="bodyStrong">{t('music.create.suno.model')}</Text>
            <SegmentedControl value={input.sunoModel} options={models.map(value => ({ value, label: modelLabels[value] ?? value }))}
                onChange={(sunoModel: MusicSunoModel) => onChange({ sunoModel })} />
        </View> : null}
        {showVocalGender && !input.instrumental ? <View style={styles.field}>
            <Text variant="bodyStrong">{t('music.create.suno.vocalGender')}</Text>
            <SegmentedControl value={input.vocalGender} options={genders.map(value => ({ value, label: t(`music.create.suno.gender.${value}`) }))}
                onChange={(vocalGender: MusicVocalGender) => onChange({ vocalGender })} />
        </View> : null}
        {styleBounds ? <View style={styles.field}>
            <Text variant="bodyStrong">{t('music.create.suno.styleWeight')}</Text>
            <StrengthSlider tone="surface" label={t('music.create.suno.styleWeight')} value={styleWeight}
                displayValue={Number(styleWeight.toFixed(2))} valueText={styleWeight.toFixed(2)}
                valueRange={{ min: styleBounds.min, max: styleBounds.max, now: styleWeight }} step={0.05}
                onChange={value => onChange({ styleInfluence: Math.round(value * 100) })} />
        </View> : null}
        {weirdBounds ? <View style={styles.field}>
            <Text variant="bodyStrong">{t('music.create.suno.weirdness')}</Text>
            <StrengthSlider tone="surface" label={t('music.create.suno.weirdness')} value={input.weirdness}
                displayValue={Number(input.weirdness.toFixed(2))} valueText={input.weirdness.toFixed(2)}
                valueRange={{ min: weirdBounds.min, max: weirdBounds.max, now: input.weirdness }} step={0.05}
                onChange={weirdness => onChange({ weirdness })} />
        </View> : null}
        {showDuration && duration ? <View style={styles.field}>
            <Text variant="bodyStrong">{t('music.create.suno.duration')}</Text>
            <MusicSunoDuration value={input.duration} bounds={duration} onChange={value => onChange({ duration: value })} />
        </View> : null}
        <View style={styles.field}>
            <Text variant="bodyStrong">{t('music.create.suno.variety')}</Text>
            <View accessibilityRole="radiogroup" style={styles.row}>{variety.map((_label, index) => <Chip key={index}
                selected={Math.round(input.variety / 25) === index}
                accessibilityRole="radio" accessibilityState={{ checked: Math.round(input.variety / 25) === index }}
                label={t(`music.create.suno.variety.${index}`)} onPress={() => onChange({ variety: index * 25 })} />)}</View>
        </View>
        {showRights && !input.instrumental ? <Chip fullWidth accessibilityRole="checkbox" accessibilityState={{ checked: rights }} selected={rights}
            label={t('app.music.suno.rights')} onPress={() => onRights(!rights)} /> : null}
    </View>;
}

const styles = StyleSheet.create({
    lyrics: { minHeight: 160, textAlignVertical: 'top' },
    section: { gap: ds.space.lg },
    field: { gap: ds.space.sm },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
});

import { View } from 'react-native';
import { Button, SegmentedControl, Text, themedStyles, useThemedStyles } from '../ui';
import { IconLabel } from '../ui/IconLabel';
import { StrengthSlider } from '../StrengthSlider';
import { instrumentLabel, type MidiTrackDoc } from '../../lib/beatNative/midi';
import { ds } from '../../theme';
import { t } from '../../lib/i18n';
import { DRUM_KITS, type BeatTrackDoc } from '../../lib/beatNative/doc';

export interface MixerStripProps {
    gainLocked?: string; panLocked?: string;
    track: BeatTrackDoc; index: number; canRemove: boolean; structuralLocked?: boolean;
    onGain: (value: number) => void; onPan: (value: number) => void;
    onMute: (value: boolean) => void; onSolo: (value: boolean) => void; onKit: (kit: string) => void; onRemove: () => void;
}
// Pan runs -1..1 in the document and 0..1 on the slider (centre at 50). Distortion Drive lives in BeatEffectRack.
const toSlider = (pan: number) => (pan + 1) / 2;
const fromSlider = (value: number) => Math.round((value * 2 - 1) * 100) / 100;

export function MixerStrip({ track, index, canRemove, structuralLocked = false, onGain, onPan, onMute, onSolo, onKit, onRemove, gainLocked, panLocked }: MixerStripProps) {
    const s = useThemedStyles(sheets);
    const name = t('beat.track', { n: index + 1 });
    return (
        <View style={s.strip} accessibilityLabel={name}>
            <Text variant="bodyStrong">{name}</Text>
            {!track.kind || track.kind === 'drums' ? <SegmentedControl value={track.kit ?? DRUM_KITS[0].id} disabled={structuralLocked} onChange={onKit} options={DRUM_KITS.map(k => ({ value: k.id, label: t(`beat.kit.${k.id}`) }))}
                accessibilityLabel={t('beat.kit', { track: name })} /> : <Text>{track.kind === 'midi' ? instrumentLabel((track as unknown as MidiTrackDoc).instrument) : t('beat.kind.audio')}</Text>}
            <StrengthSlider tone="surface" label={t('beat.gain', { track: name })} value={track.gain} disabled={!!gainLocked} onChange={onGain} />
            {gainLocked ? <Text variant="footnote" tone="secondary">{gainLocked}</Text> : null}
            <StrengthSlider tone="surface" label={t('beat.pan', { track: name })} value={toSlider(track.pan)} disabled={!!panLocked} onChange={v => onPan(fromSlider(v))} />
            {panLocked ? <Text variant="footnote" tone="secondary">{panLocked}</Text> : null}
            <View style={s.buttons}>
                <Button size="md" variant={track.mute ? 'primary' : 'secondary'} label={t('beat.mute.short')} accessibilityLabel={t('beat.mute', { track: name })}
                    accessibilityState={{ selected: track.mute }} onPress={() => onMute(!track.mute)} containerStyle={s.flex} style={track.mute ? s.selected : undefined}>
                    <IconLabel icon={track.mute ? 'check' : null} tone="onAccent">
                        <Text testID={track.mute ? `mute-selected-${track.id}` : undefined} variant="bodyStrong" tone={track.mute ? 'onAccent' : 'primary'}>{t('beat.mute.short')}</Text>
                    </IconLabel>
                </Button>
                <Button size="md" variant={track.solo ? 'primary' : 'secondary'} label={t('beat.solo.short')} accessibilityLabel={t('beat.solo', { track: name })}
                    accessibilityState={{ selected: track.solo }} onPress={() => onSolo(!track.solo)} containerStyle={s.flex} style={track.solo ? s.selected : undefined}>
                    <IconLabel icon={track.solo ? 'check' : null} tone="onAccent">
                        <Text testID={track.solo ? `solo-selected-${track.id}` : undefined} variant="bodyStrong" tone={track.solo ? 'onAccent' : 'primary'}>{t('beat.solo.short')}</Text>
                    </IconLabel>
                </Button>
                {canRemove ? <Button size="md" variant="tertiary" label={t('beat.track.remove', { track: name })} disabled={structuralLocked} onPress={onRemove} containerStyle={s.flex} /> : null}
            </View>
        </View>
    );
}
const sheets = themedStyles(p => ({
    strip: { gap: ds.space.md, padding: ds.space.lg, borderRadius: ds.radius.md, backgroundColor: p.bgElevated1, borderWidth: 1, borderColor: p.borderSubtle },
    buttons: { flexDirection: 'row', gap: ds.space.sm },
    flex: { flex: 1 },
    selected: { borderWidth: 2, borderColor: p.textPrimary },
}));

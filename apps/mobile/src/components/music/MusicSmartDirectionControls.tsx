import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { MenuIcon } from '../../lib/menuIcons';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { Chip, Icon, Text, themedStyles, useThemedStyles } from '../ui';

export type MusicSmartDirection = Readonly<{
    voice: string;
    genre: string;
    mood: string;
    tempo: string;
    structure: string;
}>;

export const EMPTY_MUSIC_SMART_DIRECTION: MusicSmartDirection = Object.freeze({
    voice: '', genre: '', mood: '', tempo: '', structure: '',
});

type DirectionKey = keyof MusicSmartDirection;
const KEYS: readonly DirectionKey[] = ['voice', 'genre', 'mood', 'tempo', 'structure'];
const META: Record<DirectionKey, { labelKey: string; promptLabel: string; icon: MenuIcon }> = {
    voice: { labelKey: 'music.create.smart.voice', promptLabel: 'Voice', icon: 'microphone' },
    genre: { labelKey: 'music.create.smart.genre', promptLabel: 'Genre', icon: 'waveform' },
    mood: { labelKey: 'music.create.smart.mood', promptLabel: 'Mood', icon: 'smiley' },
    tempo: { labelKey: 'music.create.smart.tempo', promptLabel: 'Tempo', icon: 'gauge' },
    structure: { labelKey: 'music.create.smart.structure', promptLabel: 'Song structure', icon: 'playlist' },
};
const OPTIONS: Record<DirectionKey, readonly string[]> = {
    voice: ['Female vocal', 'Male vocal', 'Duet', 'Choir', 'Spoken word', 'Instrumental'],
    genre: ['Pop', 'Rock', 'Hip-hop', 'R&B', 'Electronic', 'Cinematic', 'Folk', 'Jazz', 'Classical'],
    mood: ['Uplifting', 'Melancholic', 'Romantic', 'Dark', 'Dreamy', 'Energetic', 'Calm', 'Triumphant'],
    tempo: ['72 BPM · Slow', '84 BPM · Steady', '108 BPM · Driving', '128 BPM · Fast'],
    structure: ['Verse · chorus', 'Verse · pre-chorus · chorus', 'Intro · verse · chorus · bridge · outro', 'Loop / ambient progression'],
};

const smartText = (value: MusicSmartDirection) => (Object.keys(META) as DirectionKey[])
    .map(key => value[key] ? `${META[key].promptLabel}: ${value[key]}` : '').filter(Boolean).join('; ');

export function canMergeSmartDirectionText(base: string, value: MusicSmartDirection, max: number): boolean {
    const clean = base.replace(/\n?\[Smart direction: [^\]]*\]\s*$/u, '').trimEnd();
    const summary = smartText(value);
    if (!summary) return true;
    const joined = `${clean}${clean ? '\n' : ''}[Smart direction: ${summary}]`;
    return Array.from(joined).length <= max;
}

export function mergeSmartDirectionText(base: string, value: MusicSmartDirection, max: number): string {
    const clean = base.replace(/\n?\[Smart direction: [^\]]*\]\s*$/u, '').trimEnd();
    const summary = smartText(value);
    if (!summary) return clean;
    if (!canMergeSmartDirectionText(base, value, max)) return base;
    const suffix = `[Smart direction: ${summary}]`;
    return [clean, suffix].filter(Boolean).join('\n');
}

export function MusicSmartDirectionControls({ value, onChange, voiceLocked = false, only }: {
    value: MusicSmartDirection;
    onChange: (next: MusicSmartDirection) => void;
    voiceLocked?: boolean;
    only?: 'voice' | 'rest';
}) {
    const s = useThemedStyles(sheets);
    const [open, setOpen] = useState<DirectionKey | null>(null);
    const label = (key: DirectionKey) => t(META[key].labelKey);
    const locked = (key: DirectionKey) => voiceLocked && key === 'voice';
    const visible = (key: DirectionKey) => locked(key) ? 'Instrumental' : value[key] || 'Auto';
    const chipText = (key: DirectionKey) => {
        if (!value[key] && !locked(key)) return label(key);
        return key === 'tempo' ? visible(key).split(' · ')[0] : visible(key);
    };
    const choose = (next: string) => {
        if (!open) return;
        onChange({ ...value, [open]: next });
        setOpen(null);
    };
    return <View style={s.panel}>
        <View style={s.heading}>
            <Text variant="bodyStrong">{t('music.create.smart.title')}</Text>
            <Text variant="footnote" tone="tertiary">{t('modelPage.fact.optional')}</Text>
        </View>
        <View accessibilityLabel={t('music.create.smart.controls')} style={s.strip}>
            {KEYS.filter(key => !only || (only === 'voice' ? key === 'voice' : key !== 'voice')).map(key => {
                const selected = !!value[key] || locked(key);
                return <Pressable key={key} accessibilityRole="button" accessibilityLabel={t('music.create.smart.selected', { label: label(key), value: visible(key) })}
                    accessibilityState={{ expanded: open === key, disabled: locked(key) }} disabled={locked(key)}
                    onPress={() => setOpen(current => current === key ? null : key)}
                    style={({ pressed }) => [s.item, open === key && s.itemOpen, pressed && s.pressed]}>
                    <Icon name={META[key].icon} size={24} tint={selected ? s.selected.color : undefined} />
                    <Text variant="caption" tone={selected ? 'primary' : 'secondary'} numberOfLines={2} style={s.itemText}>{chipText(key)}</Text>
                </Pressable>;
            })}
        </View>
        {open ? <View accessibilityRole="radiogroup" accessibilityLabel={t('music.create.smart.choices', { label: label(open) })} style={s.choices}>
            <Text variant="footnote" tone="secondary" style={s.choicesTitle}>{label(open)}</Text>
            <Chip label={t('music.create.advanced.auto')} selected={!value[open]} onPress={() => choose('')} />
            {OPTIONS[open].map(option => <Chip key={option} label={option} selected={value[open] === option} onPress={() => choose(option)} />)}
        </View> : null}
    </View>;
}

const sheets = themedStyles(p => ({
    panel: { gap: ds.space.sm },
    heading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: ds.space.sm },
    strip: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.xs, borderRadius: ds.radius.lg, backgroundColor: p.bgElevated1, padding: ds.space.xs },
    item: { flexGrow: 1, flexBasis: 'auto', minWidth: 52, maxWidth: 112, minHeight: 64, alignItems: 'center', gap: ds.space.xs, borderRadius: ds.radius.md, paddingVertical: ds.space.sm },
    itemOpen: { backgroundColor: p.surface },
    itemText: { textAlign: 'center' },
    selected: { color: p.accent },
    pressed: { opacity: 0.72 },
    choices: { flexDirection: 'row', flexWrap: 'wrap', columnGap: ds.space.sm, borderRadius: ds.radius.lg, backgroundColor: p.bgElevated1, padding: ds.space.md },
    choicesTitle: { width: '100%' },
}));

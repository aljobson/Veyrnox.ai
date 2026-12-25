import { rawText } from '../lib/i18n/translate';
import { Text, TextField, Button, Chip, themedStyles, useThemedStyles } from './ui';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { IMAGE_COUNTS, SEED_MAX, VOICE_MAX, audioLengthInvalid, seedIsInvalid, type ModelOptions } from '../lib/createOptions';
import { t } from '../lib/i18n';
import { aspectLabel } from '../lib/platformFormats';
import { ds } from '../theme';

export interface OptionValues {
    readonly aspect: string | null;
    readonly count: number;
    readonly seed: string;
    readonly negative: string;
    readonly voice: string;
    readonly audioSeconds: string;
    // Unset means the model's priced default (resolveResolution / resolveAudio).
    readonly resolution?: string | null;
    readonly audio?: boolean | null;
    // Unset means the tier the catalog price buys (resolveTier).
    readonly tier?: string | null;
    // Seamless loop, for the models that take one. Unset means off.
    readonly loop?: boolean;
}

interface Props {
    /** One part of the list: the shape, the number of images, or everything else (with the count only when asked for). */
    readonly only?: 'aspect' | 'count' | 'rest';
    readonly options: ModelOptions;
    readonly values: OptionValues;
    // True for image models: they can make one to four images in one go.
    readonly showCount: boolean;
    // The resolution and audio choices shown now, already resolved to defaults, and the price line that goes with them.
    readonly resolution?: string | null;
    readonly audio?: boolean | null;
    readonly outputPrice?: string;
    // The tier shown now and the label for each tier chip (name and price), when the model offers tiers.
    readonly tier?: string | null;
    readonly tierLabel?: (id: string) => string;
    readonly onChange: (next: OptionValues) => void;
}

// The web Create page's shape, image count and Settings (seed, leave out), for the options a model's catalog entry
// declares (ADR-0153). The server checks every value again, so a control that does not apply is simply not shown.
export function CreateOptions({ only, options, values, showCount, resolution, audio, outputPrice, tier, tierLabel, onChange }: Props) {
    const styles = useThemedStyles(sheets);
    const [open, setOpen] = useState(values.seed !== '' || values.negative !== '');
    const bad = seedIsInvalid(values.seed);
    const settings = options.seed || options.negativeMax !== null;
    const set = (patch: Partial<OptionValues>) => onChange({ ...values, ...patch });

    return (
        <View style={styles.wrap}>
            {(!only || only === 'aspect') && options.aspects.length > 0 ? (
                <Group label={t('opt.aspect')} titled={!only}>
                    {options.aspects.map((a) => (
                        <Chip key={a} label={aspectLabel(a)} accessibilityLabel={rawText(a)} {...radio(values.aspect === a)} onPress={() => set({ aspect: a })} />
                    ))}
                </Group>
            ) : null}
            {(!only || only === 'rest') && <>
            {options.resolutions.length > 0 ? (
                <Group label={t('opt.resolution')}>
                    {options.resolutions.map((r) => (
                        <Chip key={r} label={r} accessibilityLabel={rawText(r)} {...radio(resolution === r)} onPress={() => set({ resolution: r })} />
                    ))}
                </Group>
            ) : null}
            {options.tiers.length > 0 ? (
                <Group label={t('opt.resolution')}>
                    {options.tiers.map((r) => (
                        <Chip key={r.id} label={tierLabel?.(r.id) ?? r.id} accessibilityLabel={rawText(tierLabel?.(r.id) ?? r.id)} {...radio(tier === r.id)} onPress={() => set({ tier: r.id })} />
                    ))}
                </Group>
            ) : null}
            {options.audioChoice ? (
                <Group label={t('opt.audio')}>
                    <Chip label={t('opt.audioOn')} accessibilityLabel={t('opt.audioOn')} {...radio(audio === true)} onPress={() => set({ audio: true })} />
                    <Chip label={t('opt.audioOff')} accessibilityLabel={t('opt.audioOff')} {...radio(audio === false)} onPress={() => set({ audio: false })} />
                </Group>
            ) : null}
            {outputPrice && (options.resolutions.length > 0 || options.audioChoice) ? (
                <Text variant="footnote" tone="warning" accessibilityLiveRegion="polite">{outputPrice}</Text>
            ) : null}
            {options.loop ? (
                <View style={styles.field}>
                    <View style={styles.switchRow}>
                        <Text variant="bodyStrong" tone="secondary" style={[styles.fieldLabel, styles.switchLabel]}>{t('opt.loop')}</Text>
                        <Switch accessibilityLabel={t('opt.loop')} accessibilityHint={t('opt.loopHelp')} value={values.loop === true} onValueChange={(loop) => set({ loop })} trackColor={{ true: styles.accentInk.color, false: styles.borderInk.color }} />
                    </View>
                    <Text variant="caption" tone="tertiary" style={styles.help}>{t('opt.loopHelp')}</Text>
                </View>
            ) : null}
            {options.voice ? (
                <View style={styles.field}>
                    <Text variant="bodyStrong" tone="secondary" style={styles.fieldLabel}>{t('opt.voice')}</Text>
                    <TextField
                        style={[styles.input, styles.negative]}
                        value={values.voice}
                        onChangeText={(v) => set({ voice: v })}
                        placeholder={t('opt.voiceExample')}
                        placeholderTextColor={styles.mutedInk.color}
                        multiline
                        maxLength={VOICE_MAX}
                        accessibilityLabel={t('opt.voice')}
                    />
                    <Text variant="caption" tone="tertiary" style={styles.help}>{t('opt.voiceHelp')}</Text>
                </View>
            ) : null}
            {options.audioLength ? (
                <View style={styles.field}>
                    <Text variant="bodyStrong" tone="secondary" style={styles.fieldLabel}>{t('opt.audioLength')}</Text>
                    <TextField
                        style={[styles.input, styles.seed]}
                        error={audioLengthInvalid(options, values.audioSeconds)}
                        value={values.audioSeconds}
                        onChangeText={(v) => set({ audioSeconds: v.replace(/\s/g, '').slice(0, 4) })}
                        placeholder={String(options.audioLength.def)}
                        placeholderTextColor={styles.mutedInk.color}
                        keyboardType="number-pad"
                        accessibilityLabel={t('opt.audioLength')}
                    />
                    <Text variant="caption" tone="tertiary" style={[styles.help, audioLengthInvalid(options, values.audioSeconds) && styles.helpBad]} accessibilityLiveRegion="polite">
                        {t('opt.audioLengthRange', { min: String(options.audioLength.min), max: String(options.audioLength.max), def: String(options.audioLength.def) })}
                    </Text>
                </View>
            ) : null}
            </>}
            {showCount && only !== 'aspect' ? (
                <Group label={t('opt.count')} titled={only !== 'count'}>
                    {IMAGE_COUNTS.map((n) => (
                        <Chip key={n} label={String(n)} accessibilityLabel={rawText(String(n))} {...radio(values.count === n)} onPress={() => set({ count: n })} />
                    ))}
                </Group>
            ) : null}
            {(!only || only === 'rest') && <>
            {settings ? (
                <View style={styles.settings}>
                    <Button variant="tertiary" label={t('opt.settings')} accessibilityRole="button" accessibilityLabel={rawText(open ? t('opt.settingsHide') : t('opt.settingsShow'))} accessibilityState={{ expanded: open }} icon={open ? 'caretDown' : 'caretRight'} onPress={() => setOpen(!open)} />
                    {open ? (
                        <View style={styles.fields}>
                            {options.seed ? (
                                <View style={styles.field}>
                                    <Text variant="bodyStrong" tone="secondary" style={styles.fieldLabel}>{t('opt.seed')}</Text>
                                    <View style={styles.seedRow}>
                                        <TextField
                                            containerStyle={styles.seedField} style={[styles.input, styles.seed]}
                                            error={bad}
                                            value={values.seed}
                                            onChangeText={(v) => set({ seed: v.replace(/\s/g, '').slice(0, 10) })}
                                            placeholder={t('opt.seedPlaceholder')}
                                            placeholderTextColor={styles.mutedInk.color}
                                            keyboardType="number-pad"
                                            accessibilityLabel={t('opt.seed')}
                                        />
                                        <Button variant="secondary" accessibilityRole="button" accessibilityLabel={t('opt.rollLabel')} onPress={() => set({ seed: String(Math.floor(Math.random() * SEED_MAX)) })} label={t('opt.roll')} />
                                    </View>
                                    <Text variant="caption" tone="tertiary" style={[styles.help, bad && styles.helpBad]} accessibilityLiveRegion="polite">
                                        {bad ? t('opt.seedRange', { max: String(SEED_MAX) }) : t('opt.seedHelp')}
                                    </Text>
                                </View>
                            ) : null}
                            {options.negativeMax !== null ? (
                                <View style={styles.field}>
                                    <Text variant="bodyStrong" tone="secondary" style={styles.fieldLabel}>{t('opt.exclude')}</Text>
                                    <TextField
                                        style={[styles.input, styles.negative]}
                                        value={values.negative}
                                        onChangeText={(v) => set({ negative: v })}
                                        placeholder={t('opt.excludeHint')}
                                        placeholderTextColor={styles.mutedInk.color}
                                        multiline
                                        maxLength={options.negativeMax}
                                        accessibilityLabel={t('opt.exclude')}
                                    />
                                    <Text variant="caption" tone="tertiary" style={styles.help}>{t('opt.excludeCount', { count: String(values.negative.length), max: String(options.negativeMax) })}</Text>
                                </View>
                            ) : null}
                        </View>
                    ) : null}
                </View>
            ) : null}
            </>}
        </View>
    );
}

const radio = (checked: boolean) => ({ accessibilityRole: 'radio', accessibilityState: { checked }, selected: checked }) as const;

/** `titled={false}` when what is around it already shows the name. */
function Group({ label, titled = true, children }: { readonly label: string; readonly titled?: boolean; readonly children: React.ReactNode }) {
    const styles = useThemedStyles(sheets);
    return (
        <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={rawText(label)}>
            {titled ? <Text variant="bodyStrong" tone="secondary" style={styles.label}>{label}</Text> : null}
            <View style={styles.chips}>{children}</View>
        </View>
    );
}

const sheets = themedStyles((p) => ({
    mutedInk: { color: p.textTertiary },
    accentInk: { color: p.accent },
    borderInk: { color: p.borderSubtle },
    switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.md, minHeight: 44 },
    switchLabel: { flex: 1 },

    wrap: { gap: ds.space.md },
    group: { gap: ds.space.sm },
    label: { color: p.textSecondary, },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    settings: { backgroundColor: p.bgElevated1, borderColor: p.borderSubtle, borderWidth: 1, borderRadius: ds.radius.md, paddingHorizontal: ds.space.md },
    fields: { gap: ds.space.md, paddingBottom: ds.space.md },
    field: { gap: ds.space.sm },
    fieldLabel: { color: p.textSecondary, },
    seedField: { flex: 1 },
    seedRow: { flexDirection: 'row', gap: ds.space.sm },
    input: { color: p.textPrimary },
    seed: { flex: 1, minHeight: 44 },
    negative: { minHeight: 70, textAlignVertical: 'top' },
    help: { color: p.textTertiary, },
    helpBad: { color: p.danger },
}));

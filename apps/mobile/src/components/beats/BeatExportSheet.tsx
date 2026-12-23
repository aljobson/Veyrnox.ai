import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Button, Checkbox, Icon, Text, TextField, themedStyles, useThemedStyles } from '../ui';
import type { MenuIcon } from '../../lib/menuIcons';
import { BeatModal } from './BeatModal';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { exportPattern, PATTERN_SLOTS, patternSounds, type BeatDoc } from '../../lib/beatNative/doc';
import { mixdownSources, mixTailSeconds, patternTailSeconds, type ExportOptions } from '../../lib/beatNative/exportShared';
import { useBeatExport } from '../../lib/beatNative/useBeatExport';
import { validMixdownTitle } from '../../lib/beatNative/mixdownSave';
import type { NativeHeldAssets } from '../../lib/beatNative/nativeHeldAssets';
import { WinBurst } from '../WinBurst';

function Choices<T extends string>({ label, value, options, disabled, hideLabel = false, onChange }: {
    label: string; value: T; options: { value: T; label: string; icon?: MenuIcon; disabled?: boolean }[]; disabled: boolean; hideLabel?: boolean; onChange(value: T): void;
}) {
    const s = useThemedStyles(sheets);
    return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={s.group}>
        {hideLabel ? null : <Text variant="footnote" tone="secondary" style={s.groupLabel}>{label}</Text>}
        <View style={s.choices}>{options.map(option => {
            const selected = value === option.value, off = disabled || !!option.disabled;
            return <Pressable key={option.value} accessibilityLabel={`${label}: ${option.label}`} accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled: off }} disabled={off} hitSlop={{ top: 4, bottom: 4 }}
                onPress={() => onChange(option.value)} style={[s.chip, selected && s.chipOn, off && s.chipOff]}>
                {option.icon ? <Icon name={option.icon} size={20} tint={selected ? s.chipOnText.color : s.chipText.color} /> : null}
                <Text variant="callout" style={selected ? s.chipOnText : s.chipText}>{option.label}</Text>
            </Pressable>;
        })}</View>
    </View>;
}
export function BeatExportSheet({ doc, recording, replacing = false, prepare, heldAssets, onClose }: { doc: BeatDoc; recording: boolean; replacing?: boolean; prepare(): Promise<void>; heldAssets: NativeHeldAssets; onClose(): void }) {
    const [options, setOptions] = useState<ExportOptions>({ kind: 'song', loops: 1, range: 'song', output: 'mix', bitDepth: 16, pattern: exportPattern(doc),
        editTrackId: doc.tracks.find(track => !track.kind || track.kind === 'drums')?.id });
    const [title, setTitle] = useState(doc.title), [rights, setRights] = useState(false);
    const x = useBeatExport(doc, prepare, recording, replacing, heldAssets);
    const patch = (change: Partial<ExportOptions>) => {
        if (change.range !== undefined && change.range !== options.range) x.resetSaved();
        setOptions(value => ({ ...value, ...change }));
    };
    const empty = !doc.tracks.some(track => track.regions.length);
    const blocked = x.busy || recording || replacing || x.state === 'opening' || x.state === 'unavailable';
    const song = options.kind === 'song';
    let hasTakes = false, sourcesValid = true;
    try { hasTakes = mixdownSources(doc, { range: options.range }).hasTakes; } catch { sourcesValid = false; }
    const tail = song ? mixTailSeconds(doc) : patternTailSeconds(doc, doc.tracks.find(track => track.id === options.editTrackId));
    const silent = !song && !patternSounds(doc, options.pattern!), paused = x.state === 'paused';
    const held = x.busy && !paused; // Closing between two files ends the export, so a tap beside the sheet does not.
    const close = () => { if (!held) onClose(); };
    return <BeatModal title={t('beatExport.title')} onClose={close} closeLabel={t('common.close')} closeDisabled={held} outsideCloses={!paused}>
        <Choices label={t('beatExport.kind')} hideLabel value={options.kind} disabled={x.busy}
            options={[{ value: 'song', label: t('beatExport.song'), icon: 'playlist' }, { value: 'pattern', label: t('beatExport.pattern'), icon: 'drum' }]} onChange={kind => patch({ kind })} />
        {song ? <>
            <Choices label={t('beatExport.range')} value={options.range} disabled={x.busy}
                options={[{ value: 'song', label: t('beatExport.whole'), icon: 'arrowsHorizontal' }, { value: 'cycle', label: t('beatExport.cycle'), icon: 'crosshair', disabled: !doc.cycle.on }]} onChange={range => patch({ range })} />
            {!doc.cycle.on && <Text variant="footnote" tone="secondary">{t('beatExport.cycleHint')}</Text>}
            <Choices label={t('beatExport.output')} value={options.output} disabled={x.busy}
                options={[{ value: 'mix', label: t('beatExport.mix'), icon: 'sliders' }, { value: 'stems', label: t('beatExport.stems'), icon: 'squares' }]} onChange={output => patch({ output })} />
            <Choices label={t('beatExport.depth')} value={String(options.bitDepth)} disabled={x.busy}
                options={[16, 24].map(depth => ({ value: String(depth), label: t('beatExport.bits', { depth }) }))} onChange={depth => patch({ bitDepth: Number(depth) as 16 | 24 })} />
        </> : <>
            <Choices label={t('beat.patterns')} value={options.pattern!} disabled={x.busy}
                options={PATTERN_SLOTS.map(slot => ({ value: slot, label: t('beat.pattern.named', { pattern: slot }), disabled: !patternSounds(doc, slot) }))} onChange={pattern => patch({ pattern })} />
            {silent && <Text>{t('beatExport.patternEmpty')}</Text>}
            <Choices label={t('beatExport.loops')} value={String(options.loops)} disabled={x.busy}
                options={[1, 2, 4, 8].map(loops => ({ value: String(loops), label: t('beatExport.loopCount', { count: loops }) }))} onChange={loops => patch({ loops: Number(loops) })} />
        </>}
        <Text variant="footnote" tone="secondary">{t('beatExport.tail', { seconds: tail.toFixed(1) })}</Text>
        {recording && <Text accessibilityLiveRegion="polite">{t('beatExport.recording')}</Text>}
        {replacing && <Text accessibilityLiveRegion="polite">{t('beatTakes.replacing')}</Text>}
        {song && empty && <Text>{t('beatExport.empty')}</Text>}
        {x.state === 'opening' && <Text>{t('beatExport.opening')}</Text>}
        {x.state === 'ready' && !x.message && !silent && !(song && empty) && <Text variant="footnote" tone="secondary">{t('beatExport.ready')}</Text>}
        {x.state === 'unavailable' && <Text accessibilityRole="alert">{t('beatExport.unavailable')}</Text>}
        {/* The hook speaks this, so the text itself is not live. */}
        {x.message && <Text accessibilityRole={x.state === 'error' ? 'alert' : undefined}>{x.message}</Text>}
        {held && <View accessible accessibilityRole="progressbar" accessibilityLabel={x.message || t('beatExport.opening')}
            accessibilityValue={{ min: 0, max: 100, now: x.percent }} />}
        {paused && <Button icon="arrowUp" label={t('beatExport.nextFile')} disabled={!!x.stopping} onPress={x.next} />}
        {x.canShareAgain(options) && <Button variant="secondary" label={t('beatExport.shareAgain')} disabled={!!x.stopping} onPress={() => x.shareAgain(options)} />}
        {(paused || x.state === 'rendering') && x.stopping !== null && x.stopping !== undefined && <Button variant="secondary" label={t('beatExport.stop')} disabled={x.stopping} onPress={x.stop} />}
        {!paused && <Button icon="arrowUp" label={t(x.state === 'error' && x.failedAction === 'share' ? 'beatExport.retryShare' : 'beatExport.render')} disabled={blocked || (song && empty) || (!song && (silent || !options.editTrackId))} onPress={() => void x.run(options)} />}
        {x.offline && <Text>{t('beatExport.offline')}</Text>}
        {x.probe === 'off' ? <Text variant="footnote" tone="secondary">{t('beatExport.saveOff')}</Text> : song && x.foreign ? <Text>{t('beatExport.otherAccount')}</Text> : song && <>
            {x.probe === 'opening' ? <Text>{t('beatExport.saveOpening')}</Text> : x.probe !== 'on' ? <>
                <Text>{t(x.probe === 'signedOut' ? 'beatExport.signIn' : x.probe === 'offline' ? 'beatExport.offline' : 'beatExport.saveError')}</Text>
                <Button label={t('beat.retry')} disabled={x.busy} onPress={() => void x.retryProbe()} />
            </> : <>
                <TextField label={t('beatExport.songTitle')} accessibilityLabel={t('beatExport.songTitle')} value={title} onChangeText={value => { if (value !== title) x.resetSaved(); setTitle(value); }} editable={!x.busy}
                    error={validMixdownTitle(title) ? undefined : t('beatExport.titleInvalid')} />
                {hasTakes && <Checkbox checked={rights} onChange={setRights} disabled={x.busy} accessibilityLabel={t('beatExport.rights')}><Text>{t('beatExport.rights')}</Text></Checkbox>}
                <Text variant="footnote" tone="secondary">{t('beatExport.saveFormat')}</Text>
                <Button label={t(x.state === 'error' && x.failedAction === 'save' ? 'beatExport.retrySave' : 'beatExport.save')} disabled={blocked || !!x.saved || empty || x.offline || !sourcesValid || !validMixdownTitle(title) || (hasTakes && !rights)} onPress={() => void x.run(options, { title, rights })} />
            </>}
        </>}
        {x.saved && <WinBurst key={x.saved.song_id} />}
        {x.saved && <Button label={t('beatExport.openMusic')} onPress={() => { close(); router.push({ pathname: '/music/[id]', params: { id: x.saved!.song_id } }); }} />}
    </BeatModal>;
}
const sheets = themedStyles(p => ({
    group: { gap: ds.space.xs },
    groupLabel: { letterSpacing: 0.4 },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.xs },
    chip: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: ds.space.xs, paddingHorizontal: ds.space.md, borderRadius: ds.radius.pill,
        borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: 'transparent' },
    chipOn: { backgroundColor: p.bgElevated2, borderColor: p.accent },
    chipOff: { opacity: 0.45 },
    chipText: { color: p.textSecondary },
    chipOnText: { color: p.textPrimary },
}));

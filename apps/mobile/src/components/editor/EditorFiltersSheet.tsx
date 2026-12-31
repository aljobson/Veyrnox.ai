import { useMemo, useState } from 'react';
import { I18nManager, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { FILTER_GROUPS, FILTERS, type FilterGroup, type FilterId } from '../../lib/editorFilterCatalogue';
import { filterChoice, filterOn, filterSwatch, FILTER_STRENGTH_STEP, type FilterChoice, type FilterPreset } from '../../lib/editorFilterPresets';
import { liveLook } from '../../lib/editorLiveLook';
import type { Clip, Timeline } from '../../lib/nativeEditorModel';
import { pictureOf } from '../../lib/timelineStrip';
import { studioColors as colors, fonts, type } from '../../theme';
import type { Look } from '../../lib/editorLookShare';
import { useAnnouncement } from '../../lib/useAnnouncement';
import type { LookActions } from './tools/useLookActions';
import { Slider } from './tools/Slider';
import { t } from '../../lib/i18n';
import { Chip } from '../ui/Chip';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';
import { EditorFilterCard, FILTER_CARD_WIDTH } from './EditorFilterCard';
import { useClipPicture, type ClipPictures } from './useClipPicture';
import { useFavouriteFilters } from './useFavouriteFilters';
import { useFilterPictures } from './useFilterPictures';

type Group = FilterGroup | 'all' | 'favourites';
const FIRST_NAMES = { none: 'editorParity.none', natural: 'editorParity.natural', warm: 'editorParity.warm', crisp: 'editorParity.crisp', mono: 'editorParity.mono' } as const;
export const filterName = (id: FilterPreset) => t(id in FIRST_NAMES ? FIRST_NAMES[id as keyof typeof FIRST_NAMES] : `editorParity.filter.${id}` as Parameters<typeof t>[0]);
const groupName = (group: Group) => t(group === 'all' ? 'library.state.all' : group === 'favourites' ? 'library.type.favourites'
    : group === 'warm' || group === 'mono' ? FIRST_NAMES[group] : `editorParity.filter.group.${group}`);
const GAP = 10;

type Props = { visible: boolean; clip: Clip | null; timeline: Timeline; pictures?: ClipPictures; actions: LookActions; severalClips: boolean; onClose(): void };

export function EditorFiltersSheet({ visible, clip, onClose, ...rest }: Props) {
    const reducedMotion = useReducedMotionResolved();
    const insets = useOptionalSafeAreaInsets();
    const [copied, setCopied] = useState<Look | null>(null), [note, setNote] = useState<string | null>(null);
    useAnnouncement(visible ? note : null, { everywhere: true });
    const close = () => { setNote(null); onClose(); };
    return <Modal visible={visible} transparent animationType={modalAnimationType(reducedMotion, 'slide')} onRequestClose={close} accessibilityViewIsModal>
        {/* Not dimmed: the picture behind it shows what the filter does. */}
        <Pressable accessible={false} accessibilityRole="button" style={styles.backdrop} onPress={close} />
        <View style={[styles.sheet, {
            paddingBottom: Math.max(18, (insets?.bottom ?? 0) + 8),
            paddingLeft: insets?.left ?? 0,
            paddingRight: insets?.right ?? 0,
        }]}>
            <View style={styles.grabber} />
            <View style={styles.header}><Text accessibilityRole="header" style={styles.title}>{t('editorParity.filters')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t('editorSimple.done')} onPress={close} style={styles.done}><Text style={styles.doneText}>{t('editorSimple.done')}</Text></Pressable></View>
            <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.body}>
                {clip ? <FilterPicker key={clip.id} clip={clip} {...rest} copied={copied} onCopied={setCopied} onNote={setNote} onRefused={close} />
                    : <View style={styles.empty}><Text style={styles.emptyTitle}>{t('editorParity.selectVideoClip')}</Text><Text style={styles.emptyBody}>{t('editorParity.selectVideoClipFilterHelp')}</Text></View>}
                {clip && note ? <Text style={styles.note}>{note}</Text> : null}
            </ScrollView>
        </View>
    </Modal>;
}

/** The filters of one clip, on its own picture at the playhead. */
function FilterPicker({ clip, timeline, pictures, actions, severalClips, copied, onCopied, onNote, onRefused }: Pick<Props, 'timeline' | 'pictures' | 'actions' | 'severalClips'> & {
    clip: Clip; copied: Look | null; onCopied(look: Look): void; onNote(note: string): void; onRefused(): void;
}) {
    const [playhead] = useState(() => pictures?.playhead() ?? 0), offset = Math.max(0, Math.min(clip.len - 1, playhead - clip.start));
    // The clip says which filter it has, so a paste, an undo or another clip is always shown as it is.
    const [last, setLast] = useState<FilterChoice>(), choice = filterChoice(clip, last), strength = choice?.strength ?? 1;
    const [favourites, toggleFavourite] = useFavouriteFilters();
    const [group, setGroup] = useState<Group>('all');
    const picture = useClipPicture(pictureOf(timeline, clip, playhead), pictures);
    const looks = useMemo(() => new Map((['none', ...FILTERS.map(filter => filter.id)] as const).map(id => [id, liveLook(filterOn(clip, id, 1), offset)])), [clip, offset]);
    const drawn = useFilterPictures(picture, useMemo(() => [...looks.values()].filter(look => look !== null), [looks]));
    // A filter whose picture is still being drawn shows its plain colour, never the picture without the filter.
    const pictureWith = (id: FilterPreset) => { const look = looks.get(id); return look ? drawn.get(look) : picture; };
    const shown = FILTERS.filter(filter => group === 'all' || (group === 'favourites' ? favourites.includes(filter.id) : filter.group === group));
    const [firstCard] = useState(() => choice ? FILTERS.findIndex(filter => filter.id === choice.id) : -1);
    // A refusal is explained in the editor behind this sheet, so the sheet gets out of the way.
    const apply = (id: FilterPreset, next: number) => { setLast({ id, strength: next }); if (!actions.preset(id, next)) onRefused(); };
    const report = (done: boolean, message: string) => { if (done) onNote(message); else onRefused(); };
    const heart = (id: FilterId) => { toggleFavourite(id); if (group === 'favourites' && favourites.length === 1 && favourites[0] === id) setGroup('all'); };
    const groups: readonly Group[] = [...(favourites.length ? ['favourites' as const] : []), 'all', ...FILTER_GROUPS];
    return <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.groups}>
            {groups.map(item => <Chip key={item} label={groupName(item)} selected={group === item} onPress={() => setGroup(item)} />)}
        </ScrollView>
        <ScrollView key={group} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cards}
            contentOffset={{ x: group === 'all' && firstCard > 0 && !I18nManager.isRTL ? firstCard * (FILTER_CARD_WIDTH + GAP) : 0, y: 0 }}>
            <EditorFilterCard name={filterName('none')} picture={pictureWith('none')} selected={choice?.id === 'none'} onPress={() => apply('none', 1)} />
            {shown.map(({ id }) => <EditorFilterCard key={id} name={filterName(id)} picture={pictureWith(id)} colour={filterSwatch(id)} selected={choice?.id === id}
                favourite={favourites.includes(id)} onPress={() => apply(id, strength || 1)} onFavourite={() => heart(id)} />)}
        </ScrollView>
        <View style={styles.controls}>
            <Slider inModal label={t('editorParity.intensity')} value={strength} min={0} max={1} step={FILTER_STRENGTH_STEP} disabled={!choice || choice.id === 'none'} format={value => `${Math.round(value * 100)}%`} onChange={value => { if (choice) apply(choice.id, value); }} />
            <View style={styles.looks}>
                <LookButton label={t('editorLook.applyAll')} disabled={!severalClips} onPress={() => report(actions.lookToAll(), t('editorLook.appliedAll'))} />
                <LookButton label={t('editorLook.copy')} onPress={() => { const look = actions.copyLook(); if (look) { onCopied(look); onNote(t('editorLook.copied')); } }} />
                <LookButton label={t('editorLook.paste')} disabled={!copied} onPress={() => { if (!copied) return; const done = actions.pasteLook(copied); if (done) setLast(undefined); report(done, t('editorLook.pasted')); }} />
            </View>
        </View>
    </>;
}

function LookButton({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress(): void }) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
        style={({ pressed }) => [styles.look, disabled && styles.lookDisabled, pressed && styles.lookPressed]}><Text style={styles.lookText}>{label}</Text></Pressable>;
}

const SIDE = 18;
const styles = StyleSheet.create({
    backdrop: { flex: 1 }, sheet: { maxHeight: '88%', gap: 8, paddingTop: 10, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: '#303034', backgroundColor: '#1a1a1c' },
    grabber: { width: 42, height: 5, alignSelf: 'center', borderRadius: 3, backgroundColor: '#c7c3d4' }, header: { minHeight: 44, alignItems: 'center', justifyContent: 'center' }, title: { color: colors.text, fontFamily: fonts.display, fontSize: 20 },
    done: { position: 'absolute', end: SIDE, minWidth: 60, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' }, doneText: { color: colors.accent, fontSize: 16, fontWeight: '700' },
    scroll: { flexGrow: 0, flexShrink: 1 }, body: { gap: 14, paddingBottom: 4 },
    groups: { gap: 8, paddingHorizontal: SIDE }, cards: { gap: GAP, paddingHorizontal: SIDE }, controls: { gap: 14, paddingHorizontal: SIDE },
    looks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, look: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#303034' },
    lookDisabled: { opacity: 0.4 }, lookPressed: { opacity: 0.65 }, lookText: { color: colors.text, fontSize: 15, fontWeight: '700' },
    note: { ...type.body, color: colors.body, paddingHorizontal: SIDE },
    empty: { gap: 6, marginHorizontal: SIDE, padding: 18, borderRadius: 18, backgroundColor: '#232326' }, emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' }, emptyBody: { color: colors.muted, fontSize: 14, textAlign: 'center' },
});

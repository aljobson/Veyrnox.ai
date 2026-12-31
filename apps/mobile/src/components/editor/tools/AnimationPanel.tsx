import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { motionLookOf } from '../../../../../../app/veyrnox/_lib/editorAnimationCatalog.mjs';
import { t, plural, formatNumber } from '../../../lib/i18n';
import type { AnimationOptions } from '../../../lib/editorTextEdit';
import type { TextClip } from '../../../lib/nativeEditorModel';
import { Chip } from '../../ui/Chip';
import { useReducedMotionResolved } from '../../ui/useReducedMotion';
import { styles } from '../fullEditorStyles';
import { Action, ToolHeading } from '../EditorControls';
import { sampleWords } from './CaptionPresetSection';
import { MotionCard, useMotionFrame } from './MotionCard';
import { motionGroupName, motionGroups, motionLookName, motionLooks, type MotionGroup } from './motionLooks';
import { Slider } from './Slider';
import type { ToolPanelProps } from './types';

const GAP = 8, COLUMNS = 3;
const SAMPLE = 'Aa';
type Props = Pick<ToolPanelProps, 'selection' | 'selected' | 'textActions'> & Partial<Pick<ToolPanelProps, 'timeline'>>;

/** Every motion as a moving card. One tap gives it to the selected clip; length and strength follow below. */
export function AnimationPanel({ selection, selected, textActions, timeline }: Props) {
    const usable = !!selected && (selection?.track === 'text' || selection?.track === 'video');
    return <>
        <ToolHeading title={t('editor.animation')} detail={selection ? t('editor.layermotion') : t('editor.selectalayer')} />
        {usable ? <MotionPicker key={selected.id} selection={selection!} selected={selected} textActions={textActions} timeline={timeline} />
            : <Text style={styles.body}>{t('editorText.visualSelection')}</Text>}
    </>;
}

function MotionPicker({ selection, selected, textActions, timeline }: Props & { selection: NonNullable<Props['selection']>; selected: NonNullable<Props['selected']> }) {
    const title = selection.track === 'text' ? selected as TextClip : null, groups = motionGroups(!!title), animation = selected.animation;
    // Opens on the group the clip already uses.
    const [group, setGroup] = useState<MotionGroup>(() => groups.find(item => ![null, 'none'].includes(motionLookOf(selected, item))) ?? 'in');
    const [width, setWidth] = useState(0), card = Math.max(0, Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS));
    const frame = useMotionFrame(useReducedMotionResolved() === false);
    const chosen = motionLookOf(selected, group), sample = title ? sampleWords(title.text).join(' ') || SAMPLE : SAMPLE;
    const alike = title ? (timeline?.text ?? []).filter(item => !!item.caption === !!title.caption) : [];
    const frames = (value: number) => plural('editorText.framesSeconds', value, { seconds: formatNumber(value / 30, 2) });
    const looping = group === 'loop' || group === 'camera';
    const edge = group === 'out' || (group !== 'in' && (animation?.in ?? 'none') === 'none') ? 'out' : 'in';
    const moving = (animation?.[looping ? 'combo' : edge] ?? 'none') !== 'none';
    const retime = (change: AnimationOptions) => {
        if (!animation) return;
        if (looping) textActions?.applyAnimation('loop', animation.combo ?? 'none', { period: animation.period ?? 60, amount: animation.amount ?? .5, ...change });
        else textActions?.applyAnimation(edge, animation[edge] ?? 'none', { duration: animation.duration, ...change });
    };
    return <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={t('editorText.motion.groups')} contentContainerStyle={local.groups}>
            {groups.map(item => <Chip key={item} label={motionGroupName(item)} selected={group === item} onPress={() => setGroup(item)} />)}
        </ScrollView>
        <View style={local.grid} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
            <MotionCard name={t('editorText.animationName0')} sample={sample} frame={frame} width={card} selected={chosen === 'none'} onPress={() => { if (chosen !== 'none') textActions?.motionLook(group, 'none'); }} />
            {motionLooks[group].map(look => <MotionCard key={look.id} name={motionLookName(look) ?? look.id} look={look} sample={sample} frame={frame} width={card} selected={chosen === look.id}
                onPress={() => { if (chosen !== look.id) textActions?.motionLook(group, look.id); }} />)}
        </View>
        {moving && looping ? <>
            {group === 'loop' ? <Slider label={t('editorText.period')} value={animation?.period ?? 60} min={1} max={600} step={1} format={frames} onChange={period => retime({ period })} /> : null}
            <Slider label={t('editorText.strength')} value={Math.round((animation?.amount ?? .5) * 100)} min={0} max={100} step={1}
                format={value => t('editorText.percent', { value: formatNumber(value, 0) })} onChange={value => retime({ amount: value / 100 })} />
        </> : null}
        {moving && !looping ? <Slider label={t('editorText.duration')} value={animation?.duration ?? 15} min={1} max={120} step={1} format={frames} onChange={duration => retime({ duration })} /> : null}
        {alike.length > 1 && chosen ? <Action label={t(title?.caption ? 'editorText.motion.applyCaptions' : 'editorText.motion.applyTitles')}
            onPress={() => textActions?.motionLook(group, chosen, alike.map(item => ({ track: 'text' as const, id: item.id })))} /> : null}
        {moving && (animation?.offset ?? 0) > 0 ? <><Text style={styles.panelDetail}>{t('editorText.trimmed')}</Text>
            <Action label={t('editorText.restart')} onPress={() => retime({ restart: true })} /></> : null}
        {animation && [animation.in, animation.out, animation.combo ?? 'none'].some(name => name !== 'none')
            ? <Action label={t('editorText.clear')} onPress={() => textActions?.resetAnimation()} /> : null}
    </>;
}
const local = StyleSheet.create({ groups: { gap: GAP }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP } });

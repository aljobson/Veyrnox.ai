import { useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { MIN_TARGET } from '../../lib/a11y';
import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { displayLabel } from '../../lib/displayLabels';
import { GROUPS, optionLabel, type Picks } from '../../lib/oddlingsBuilder';
import type { StageFocus, StageScene } from '../../lib/oddlings/stageNative';
import { useKeyboardHeight } from '../../lib/useKeyboardHeight';
import { ds } from '../../theme';
import { themedStyles, useThemedStyles } from '../ui/AppearanceContext';
import { Text } from '../ui/Text';
import { OddlingStage } from './OddlingStage';

const HEIGHT = { share: 0.38, least: 220, most: 360, shareSideways: 0.45 };
const MOST_NAMED = 3;
const VIEWS = [['face', 'oddlings.figure.closeUp'], ['body', 'oddlings.figure.fullBody']] as const;

/** The builder's live preview, pinned above the choices. It steps aside while the person types, so the field has room. */
export function OddlingPreview({ picks, focus, onFocus }: { picks: Picks; focus: StageFocus; onFocus: (focus: StageFocus) => void }) {
    const s = useThemedStyles(sheets);
    const window = useWindowDimensions().height, typing = useKeyboardHeight() > 0;
    const [scene, setScene] = useState<StageScene | null>(null), [attempt, setAttempt] = useState(0);
    // Read from the figure on screen, not from a pick whose pictures are still loading.
    const later = scene ? GROUPS.filter(({ id }) => scene.picks[id] && !scene.seen.has(id)).map(({ id }) => displayLabel(optionLabel(id, scene.picks[id]))) : [];
    const named = later.length > MOST_NAMED ? [...later.slice(0, MOST_NAMED), `+${later.length - MOST_NAMED}`] : later;
    return (
        <View style={[s.box, { height: Math.min(HEIGHT.most, window * HEIGHT.shareSideways, Math.max(HEIGHT.least, window * HEIGHT.share)) }, typing && s.away]}>
            <OddlingStage picks={picks} focus={focus} attempt={attempt} onStatus={setScene} label={t('oddlings.figure.label')} />
            <View style={s.foot} pointerEvents="box-none">
                <View style={s.note} pointerEvents="box-none">
                    {scene?.missing ? <Pressable accessibilityRole="button" onPress={() => setAttempt((n) => n + 1)} style={[s.chip, s.retry]}>
                        <Text variant="caption" tone="onMedia">{t('oddlings.figure.missing')}</Text>
                        <Text variant="caption" tone="onMedia" style={s.link}>{t('recovery.retry')}</Text>
                    </Pressable> : named.length ? <View style={s.chip}><Text variant="caption" tone="onMedia" accessibilityLiveRegion="polite">{rawText(t('oddlings.figure.later', { picks: named.join(', ') }))}</Text></View> : null}
                </View>
                <View style={s.views} accessibilityLabel={t('oddlings.figure.view')}>
                    {VIEWS.map(([id, key]) => {
                        const on = id === 'body' ? focus === 'body' : focus !== 'body';
                        return <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onFocus(id)} style={[s.view, on && s.viewOn]}>
                            <Text variant="caption" tone={on ? 'onAccent' : 'onMedia'}>{t(key)}</Text>
                        </Pressable>;
                    })}
                </View>
            </View>
        </View>
    );
}

const sheets = themedStyles((p) => ({
    box: { overflow: 'hidden' },
    away: { display: 'none' },
    foot: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: ds.space.sm, padding: ds.space.md },
    note: { flex: 1, maxWidth: '36%', alignItems: 'flex-start' },
    chip: { backgroundColor: p.mediaShade, borderRadius: ds.radius.sm, paddingHorizontal: ds.space.sm, paddingVertical: ds.space.xs },
    retry: { minHeight: MIN_TARGET, justifyContent: 'center' },
    link: { textDecorationLine: 'underline' },
    views: { backgroundColor: p.mediaShade, borderRadius: ds.radius.lg, padding: ds.space.xxs },
    view: { minHeight: MIN_TARGET, justifyContent: 'center', alignItems: 'center', paddingHorizontal: ds.space.md, borderRadius: ds.radius.lg - ds.space.xxs },
    viewOn: { backgroundColor: p.accent },
}));

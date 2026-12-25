import { KeyboardFocusContext, SheetFocusContext } from '../../KeyboardFocusContext';
import { BODY_MAX_FONT_SCALE } from '../../../lib/a11y';
import { type ComponentRef, useContext, useRef, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { Button, Text, TextField, themedStyles, useThemedStyles } from '../../ui';
import { t } from '../../../lib/i18n';
import { limitTyped } from '../../../lib/music/video/shared';
import { number, videoErrorText } from '../../../lib/music/video/text';
import type { VideoError as VideoErrorValue } from '../../../lib/music/video/types';
import { ds } from '../../../theme';

const threeLineSample = ['M', 'M', 'M'].join('\n');

export const videoSheets = themedStyles((p, ramp) => ({
    promptLine: { lineHeight: ramp.body.lineHeight },
    screen: { flex: 1, backgroundColor: p.bg },
    content: { gap: ds.space.lg },
    group: { gap: ds.space.md },
    tight: { gap: ds.space.xs },
    inset: { gap: ds.space.sm, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: ds.radius.lg, padding: ds.space.md },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    mediaRow: { flexDirection: 'row', alignItems: 'center', gap: ds.space.md },
    mediaCopy: { flex: 1, gap: ds.space.xs },
    switchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.md, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: ds.radius.md, padding: ds.space.md },
    line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: ds.space.md, rowGap: ds.space.xs, paddingVertical: ds.space.sm },
    ruled: { borderTopWidth: 1, borderTopColor: p.borderSubtle },
    grow: { flexShrink: 1 },
    track: { height: 8, borderRadius: ds.radius.pill, backgroundColor: p.borderSubtle, overflow: 'hidden' },
    fill: { height: 8, backgroundColor: p.accent },
}));

/** What went wrong and what to do; the wait a 429 or 503 asked for is said in seconds. */
export function VideoError({ error, onRetry }: { error?: VideoErrorValue | null; onRetry?: () => void }) {
    const s = useThemedStyles(videoSheets);
    if (!error) return null;
    return <View style={s.group}>
        <Text variant="callout" tone="danger" accessibilityRole="alert">{videoErrorText(error)}</Text>
        {onRetry ? <Button variant="secondary" size="md" label={t('app.music.video.retry')} onPress={onRetry} /> : null}
    </View>;
}

/** A text box with its limit, and the problem said beside it. Text past the limit is cut only with a notice (A8). */
export function VideoTextField({ label, help, value, max, onChange, onBlur, problem, placeholder, disabled, testID, autoFocus, pinned }: {
    label: string; help?: string; value: string; max: number; onChange: (value: string) => void; onBlur?: () => void;
    problem?: string | null; placeholder?: string; disabled?: boolean; testID?: string; autoFocus?: boolean; pinned?: boolean;
}) {
    const s = useThemedStyles(videoSheets);
    const sheet = useContext(SheetFocusContext);
    const reveal = useContext(KeyboardFocusContext);
    const group = useRef<ComponentRef<typeof View>>(null);
    const scale = Math.min(useWindowDimensions().fontScale, BODY_MAX_FONT_SCALE);
    const [shortened, setShortened] = useState(false);
    const [threeLines, setThreeLines] = useState<number>();
    const length = [...value].length;
    const count = `${number(length)}/${number(max)}`;
    return <View ref={group} collapsable={false} style={s.tight} onLayout={() => {
        if (sheet && sheet.target() === group.current) reveal?.();
    }}>
        {pinned ? <Text testID="video-three-lines" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            variant="body" style={{ position: 'absolute', opacity: 0 }} onLayout={e => setThreeLines(e.nativeEvent.layout.height)}>{threeLineSample}</Text> : null}
        <TextField testID={testID}
            onFocus={() => { sheet?.focus(group.current, true); }}
            style={pinned ? { paddingVertical: 0, maxHeight: threeLines } : sheet ? { maxHeight: Math.ceil((s.promptLine.lineHeight ?? 22) * scale) * 3 + 2 * ds.space.md } : undefined} autoFocus={autoFocus} label={label} value={value} multiline editable={!disabled} placeholder={placeholder} error={problem ?? undefined}
            accessibilityHint={help} onBlur={() => { if (sheet && sheet.target() === group.current) sheet.focus(null, false); onBlur?.(); }} onChangeText={text => { const cut = limitTyped(value, text, max); setShortened(cut.cut); onChange(cut.text); }} />
        <Text variant="caption" tone="tertiary" accessibilityLabel={t('musicVideo.characters', { count: number(length), max: number(max) })}>{count}</Text>
        {help ? <Text variant="footnote" tone="secondary">{help}</Text> : null}
        {shortened ? <Text variant="footnote" tone="warning" accessibilityRole="alert">{t('app.music.video.limit.shortened', { max: number(max) })}</Text> : null}
        {!shortened && length >= max ? <Text variant="footnote" tone="warning">{t('app.music.video.limit.reached', { max: number(max) })}</Text> : null}
    </View>;
}

/** The prompt as the form holds it, above a panel that covers the form (A7). Read only here: the Look panel is where it is edited. */
export function PromptPinned({ label, value }: { label: string; value: string }) {
    const s = useThemedStyles(videoSheets);
    const [maxHeight, setMaxHeight] = useState<number>();
    return <View style={s.tight} testID="video-prompt-pinned" accessible accessibilityLabel={value ? `${label}: ${value}` : label}>
        <Text variant="footnote" tone="secondary">{label}</Text>
        {value ? <ScrollView testID="video-prompt-scroll" style={{ maxHeight }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            <Text variant="body" onTextLayout={({ nativeEvent: { lines } }) => {
                const third = lines[2];
                setMaxHeight(third ? third.y + third.height : undefined);
            }}>{value}</Text>
        </ScrollView> : null}
    </View>;
}

export function MoneyLine({ label, amount, sub, strong, ruled = true }: { label: string; amount: string; sub?: string; strong?: boolean; ruled?: boolean }) {
    const s = useThemedStyles(videoSheets);
    return <View accessible accessibilityLabel={[label, amount, sub].filter(Boolean).join(', ')} style={[s.line, ruled && s.ruled]}>
        <View style={s.grow}>
            <Text variant={strong ? 'bodyStrong' : 'body'}>{label}</Text>
            {sub ? <Text variant="caption" tone="tertiary">{sub}</Text> : null}
        </View>
        <Text variant={strong ? 'bodyStrong' : 'body'} tone="warning">{amount}</Text>
    </View>;
}

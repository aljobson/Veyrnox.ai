import type { ReactNode, RefObject } from 'react';
import { View } from 'react-native';
import { ds } from '../../theme';
import { rawText, t } from '../../lib/i18n';
import { useKeyboardOpen } from '../../lib/useKeyboardOpen';
import { PromptRing } from '../home/PromptRing';
import { Card, Chip, themedStyles, useThemedStyles } from '../ui';
import { createTypeLabel, type CreateType } from './CreateTypeTabs';

const TYPES: readonly { type: CreateType; chip: Parameters<typeof t>[0] }[] = [
    { type: 'image', chip: 'mediaKind.image' },
    { type: 'video', chip: 'mediaKind.video' },
    { type: 'musicVideo', chip: 'explore.kind.musicVideo' },
    { type: 'song', chip: 'explore.kind.song' },
];

/** The one Create box: the ringed card that holds the words, the files, what to make and its settings. `on` false draws the parts bare. */
export function CreateBox({ on, top, children }: { on: boolean; top?: RefObject<number>; children: ReactNode }) {
    const s = useThemedStyles(sheets);
    const typing = useKeyboardOpen();
    if (!on) return <>{children}</>;
    return <View testID="create-one-box" onLayout={event => { if (top) top.current = event.nativeEvent.layout.y; }}>
        <PromptRing active={typing}><Card style={s.card}>{children}</Card></PromptRing>
    </View>;
}

/** The four choices, all on screen at once, as on Home. */
export function CreateTypeRow({ value, onChange, disabled = false }: { value: CreateType; onChange: (next: CreateType) => void; disabled?: boolean }) {
    const s = useThemedStyles(sheets);
    return <View testID="create-type-row" accessibilityLabel={rawText(t('app.create.goal.label'))} style={s.types}>
        {TYPES.map(({ type, chip }) => <Chip key={type} testID={`create-type-${type}`} label={t(chip)} accessibilityLabel={createTypeLabel(type)} selected={type === value}
            disabled={disabled} onPress={() => { if (type !== value) onChange(type); }} />)}
    </View>;
}

const sheets = themedStyles(() => ({
    card: { gap: ds.space.md, padding: ds.space.md },
    types: { flexDirection: 'row', flexWrap: 'wrap', columnGap: ds.space.sm },
}));

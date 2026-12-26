import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { t, rawText } from '../../lib/i18n';
import { ds } from '../../theme';
import { SongCover } from '../library/MediaTape';
import { Card, Icon, Text, themedStyles, useThemedStyles } from '../ui';

export function DiscoverShelf<T>({ title, items, render, onToggle }: {
    onToggle?: () => void; title: string; items: readonly T[]; render: (item: T) => ReactNode;
}) {
    const s = useThemedStyles(sheets);
    const [expanded, setExpanded] = useState(false);
    const control = useRef<ComponentRef<typeof Pressable>>(null);
    const changed = useRef(false);
    const { width, fontScale } = useWindowDimensions();
    useEffect(() => {
        if (!changed.current) return;
        const frame = requestAnimationFrame(() => {
            if (control.current) AccessibilityInfo.sendAccessibilityEvent(control.current, 'focus');
        });
        return () => cancelAnimationFrame(frame);
    }, [expanded]);
    if (!items.length) return null;
    const action = expanded ? t('musicDiscover.home.back') : t('musicDiscover.home.seeAll');
    const size = Math.min(width - 56, Math.round(164 * Math.max(1, fontScale)));
    return <View style={s.section}>
        <View style={s.head}>
            <Text variant="title3" accessibilityRole="header" style={s.title}>{title}</Text>
            {items.length > 1 ? <Pressable ref={control} style={s.toggle} accessibilityRole="button"
                accessibilityState={{ expanded }} accessibilityLabel={rawText(action) + ', ' + rawText(title)}
                onPress={() => { onToggle?.(); changed.current = true; setExpanded(!expanded); }}>
                <Text variant="bodyStrong" tone="accent">{action}</Text>
            </Pressable> : null}
        </View>
        {expanded ? <View style={fontScale > 1.4 ? s.section : s.grid}>{items.map((item, index) => <View key={index} style={fontScale > 1.4 ? undefined : s.cell}>{render(item)}</View>)}</View> :
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.strip}>
                {items.slice(0, 6).map((item, index) => <View key={index} style={{ width: size }}>{render(item)}</View>)}
            </ScrollView>}
    </View>;
}

// `playback` draws the play mark when the whole tile plays; `play` is a button of its own when the tile opens something else.
export function DiscoverTile({ title, uri, detail, label, onPress, playback, play, children }: {
    title: string; uri?: string; detail?: string; playback?: boolean; play?: { playing: boolean; label: string; onPress: () => void }; label: string; onPress: () => void; children?: ReactNode;
}) {
    const s = useThemedStyles(sheets);
    return <View style={s.tile}>
        <Card accessibilityLabel={label} onPress={onPress} style={s.card}>
            <View style={s.art}><SongCover uri={uri} title={title} />{playback !== undefined ? <View style={s.corner}><PlayMark playing={playback} /></View> : null}</View>
            <Text variant="bodyStrong">{title}</Text>
            {detail ? <Text variant="footnote" tone="secondary">{detail}</Text> : null}
        </Card>
        {play ? <View style={s.overArt} pointerEvents="box-none">
            <Pressable accessibilityRole="button" accessibilityLabel={rawText(play.label)} onPress={play.onPress} style={s.corner}><PlayMark playing={play.playing} /></Pressable>
        </View> : null}
        {children}
    </View>;
}

function PlayMark({ playing }: { playing: boolean }) {
    const s = useThemedStyles(sheets);
    return <View style={s.mark}><Icon name={playing ? 'pauseCircle' : 'play'} size={20} tone="onAccent" /></View>;
}

const sheets = themedStyles(p => ({
    section: { gap: ds.space.xs },
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: ds.space.sm },
    title: { flexGrow: 1, flexShrink: 1 },
    toggle: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
    strip: { gap: ds.space.md, paddingVertical: ds.space.xs },
    grid: { gap: ds.space.md, flexDirection: 'row', flexWrap: 'wrap' },
    cell: { flexBasis: '45%', flexGrow: 1 },
    tile: { gap: ds.space.xs },
    card: { gap: ds.space.xs, padding: ds.space.sm },
    art: { width: '100%', aspectRatio: 1, borderRadius: ds.radius.md, overflow: 'hidden' },
    // The cover's place inside the card, so the button sits on the picture without being part of the tile's own button.
    overArt: { position: 'absolute', top: ds.space.sm, start: ds.space.sm, end: ds.space.sm, aspectRatio: 1 },
    corner: { position: 'absolute', bottom: 0, end: 0, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    mark: { width: 36, height: 36, borderRadius: ds.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: p.accent },
}));

import { createContext, useContext, useEffect, useState } from 'react';
import { Animated, Easing, View, type StyleProp, type ViewStyle } from 'react-native';

import { t } from '../lib/i18n';
import { colors, ds } from '../theme';
import { themedStyles, useThemedStyles } from './ui';
import { useReducedMotion } from './ui/useReducedMotion';

export type LoadingSkeletonVariant = 'grid' | 'list' | 'form' | 'dashboard'
    // Shapes of particular screens: Create's tiles, Library's grid and rows, one-column posters, a media detail page.
    | 'tiles' | 'cards' | 'rows' | 'posters' | 'detail';

const SWEEP_MS = 1600;
// One clock for every box, so the band crosses them together. Null means stay still.
const Sweep = createContext<{ progress: Animated.Value; width: number } | null>(null);

function useSweep() {
    const reduced = useReducedMotion();
    const [progress] = useState(() => new Animated.Value(0));
    const [width, setWidth] = useState(0);
    useEffect(() => {
        if (reduced || !width) return;
        const loop = Animated.loop(Animated.timing(progress, { toValue: 1, duration: SWEEP_MS, easing: Easing.linear, useNativeDriver: true }));
        loop.start();
        return () => loop.stop();
    }, [reduced, width, progress]);
    return { sweep: reduced || !width ? null : { progress, width }, setWidth };
}

function Band({ sweep }: { sweep: { progress: Animated.Value; width: number } | null }) {
    const styles = useThemedStyles(sheets);
    return sweep ? <Animated.View
        pointerEvents="none"
        style={[styles.band, { width: sweep.width, transform: [{ translateX: sweep.progress.interpolate({ inputRange: [0, 1], outputRange: [-sweep.width, sweep.width] }) }] }]}
    /> : null;
}

// A grey box. The shimmer lives inside it, so only the boxes move.
function Bone({ style }: { style: StyleProp<ViewStyle> }) {
    const styles = useThemedStyles(sheets);
    return <View style={[styles.bone, style]}><Band sweep={useContext(Sweep)} /></View>;
}

/** The same band behind the words of a frame that is waiting for its picture. Fills its parent; still with reduced motion. */
export function Shimmer() {
    const styles = useThemedStyles(sheets);
    const { sweep, setWidth } = useSweep();
    return <View testID="shimmer" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={styles.fill} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}><Band sweep={sweep} /></View>;
}

export function LoadingSkeleton({ label, variant, rows }: { label?: string; variant: LoadingSkeletonVariant; rows?: number }) {
    const styles = useThemedStyles(sheets);
    const name = label ?? t('common.loading');
    const { sweep, setWidth } = useSweep();
    return <View
        style={styles.wrap}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={name}
        accessibilityState={{ busy: true }}
    >
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Sweep.Provider value={sweep}>
                {variant === 'grid' ? <GridSkeleton />
                    : variant === 'list' ? <ListSkeleton count={rows} />
                    : variant === 'form' ? <FormSkeleton />
                    : variant === 'tiles' ? <TilesSkeleton />
                    : variant === 'cards' ? <CardsSkeleton />
                    : variant === 'rows' ? <RowsSkeleton />
                    : variant === 'posters' ? <PostersSkeleton />
                    : variant === 'detail' ? <DetailSkeleton />
                    : <DashboardSkeleton />}
            </Sweep.Provider>
        </View>
    </View>;
}

function GridSkeleton() {
    const styles = useThemedStyles(sheets);
    return <View style={styles.grid}>{Array.from({ length: 6 }, (_, index) => (
        <View key={index} style={styles.gridCard}><Bone style={styles.media} /><Bone style={styles.lineLong} /><Bone style={styles.lineShort} /></View>
    ))}</View>;
}

function ListSkeleton({ count = 4 }: { count?: number }) {
    const styles = useThemedStyles(sheets);
    return <View style={styles.stack}>{Array.from({ length: count }, (_, index) => (
        <View key={index} style={styles.row}><Bone style={styles.thumb} /><View style={styles.copy}><Bone style={styles.lineLong} /><Bone style={styles.lineShort} /></View></View>
    ))}</View>;
}

function FormSkeleton() {
    const styles = useThemedStyles(sheets);
    return <View style={styles.stack}><Bone style={styles.titleLine} /><Bone style={styles.lineLong} />
        {Array.from({ length: 4 }, (_, index) => <View key={index} style={styles.formCard}><Bone style={styles.icon} /><View style={styles.copy}><Bone style={styles.lineLong} /><Bone style={styles.lineShort} /></View></View>)}
    </View>;
}

function TilesSkeleton() {
    const styles = useThemedStyles(sheets);
    return <View style={styles.stack}><Bone style={styles.titleLine} /><Bone style={styles.lineLong} />
        <View style={styles.pair}>{Array.from({ length: 6 }, (_, index) => <Bone key={index} style={styles.tile} />)}</View>
    </View>;
}

function CardsSkeleton() {
    const styles = useThemedStyles(sheets);
    return <View style={styles.pair}>{Array.from({ length: 4 }, (_, index) => (
        <View key={index} style={styles.card}><Bone style={styles.square} /><Bone style={styles.lineLong} /><Bone style={styles.lineShort} /></View>
    ))}</View>;
}

function RowsSkeleton() {
    const styles = useThemedStyles(sheets);
    return <View>{Array.from({ length: 4 }, (_, index) => (
        <View key={index} style={styles.hairlineRow}><Bone style={styles.square72} /><View style={styles.copy}><Bone style={styles.lineLong} /><Bone style={styles.lineShort} /><Bone style={styles.pill} /></View></View>
    ))}</View>;
}

function PostersSkeleton() {
    const styles = useThemedStyles(sheets);
    return <View style={styles.stack}>{Array.from({ length: 3 }, (_, index) => (
        <View key={index} style={styles.posterCard}><Bone style={styles.poster} /><View style={styles.posterCopy}><Bone style={styles.lineLong} /><Bone style={styles.lineShort} /></View></View>
    ))}</View>;
}

function DetailSkeleton() {
    const styles = useThemedStyles(sheets);
    return <View style={styles.stack}><Bone style={styles.lineShort} /><Bone style={styles.titleLine} />
        <Bone style={styles.wide} /><Bone style={styles.lineLong} /><Bone style={styles.lineLong} /><Bone style={styles.cta} />
    </View>;
}

function DashboardSkeleton() {
    const styles = useThemedStyles(sheets);
    return <View style={styles.stack}><Bone style={styles.titleLine} /><Bone style={styles.lineShort} />
        <Bone style={styles.dashboardHero} />
        {Array.from({ length: 3 }, (_, index) => <View key={index} style={styles.dashboardRow} />)}
    </View>;
}

const sheets = themedStyles((p) => ({
    // No padding of its own: every screen already pads, and the boxes must start where the content does.
    wrap: { width: '100%' },
    bone: { overflow: 'hidden' },
    fill: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, overflow: 'hidden' },
    band: { position: 'absolute', top: 0, bottom: 0, start: 0, opacity: 0.16, experimental_backgroundImage: `linear-gradient(90deg, transparent 34%, ${p.accent} 50%, transparent 66%)` },
    stack: { gap: ds.space.md },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: ds.space.md },
    pair: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: ds.space.sm },
    tile: { width: '48.7%', height: 150, borderRadius: ds.radius.md, backgroundColor: p.surface },
    card: { width: '48.4%', gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.md, borderWidth: 1, borderColor: p.borderSubtle },
    square: { width: '100%', aspectRatio: 1, borderRadius: ds.radius.sm, backgroundColor: p.surface },
    hairlineRow: { flexDirection: 'row', gap: ds.space.md, paddingVertical: ds.space.md, borderBottomWidth: 1, borderColor: p.borderSubtle },
    square72: { width: 72, height: 72, borderRadius: ds.radius.sm, backgroundColor: p.surface },
    pill: { width: '55%', height: 32, borderRadius: ds.radius.md, backgroundColor: p.surface },
    posterCard: { borderRadius: ds.radius.md, borderWidth: 1, borderColor: p.borderSubtle, overflow: 'hidden' },
    poster: { width: '100%', height: 160, backgroundColor: p.surface },
    posterCopy: { padding: ds.space.lg, gap: ds.space.sm },
    wide: { width: '100%', aspectRatio: 16 / 9, borderRadius: ds.radius.md, backgroundColor: p.surface },
    cta: { width: '100%', height: 48, borderRadius: ds.radius.md, backgroundColor: p.surface },
    gridCard: { width: '48.4%', gap: ds.space.sm, paddingBottom: ds.space.sm },
    media: { width: '100%', aspectRatio: 0.92, borderRadius: ds.radius.md, backgroundColor: p.surface },
    row: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: ds.space.md, padding: ds.space.md, borderRadius: ds.radius.md, backgroundColor: p.bgElevated1, borderWidth: 1, borderColor: p.borderSubtle },
    thumb: { width: 60, height: 60, borderRadius: ds.radius.sm, backgroundColor: p.surface },
    copy: { flex: 1, gap: ds.space.sm },
    formCard: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: ds.space.md, padding: ds.space.md, borderRadius: ds.radius.md, backgroundColor: p.bgElevated1, borderWidth: 1, borderColor: p.borderSubtle },
    icon: { width: 44, height: 44, borderRadius: ds.radius.sm, backgroundColor: p.surface },
    dashboardHero: { height: 120, borderRadius: ds.radius.lg, backgroundColor: p.surface },
    dashboardRow: { height: 76, borderRadius: ds.radius.md, backgroundColor: p.bgElevated1, borderWidth: 1, borderColor: p.borderSubtle },
    titleLine: { width: '52%', height: 26, borderRadius: ds.radius.xs, backgroundColor: p.surfacePressed },
    lineLong: { width: '72%', height: 12, borderRadius: ds.radius.xs, backgroundColor: p.surfacePressed },
    lineShort: { width: '42%', height: 10, borderRadius: ds.radius.xs, backgroundColor: p.borderSubtle },
}));

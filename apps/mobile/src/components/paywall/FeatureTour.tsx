import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, I18nManager, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { CURATED_POSTERS } from '../../lib/cinemaViewer';
import { FIRST_RUN_PREVIEW_ASPECT_RATIO, GoalPreviewStage } from '../GoalPreviewStage';
import { GOAL_PREVIEW_CYCLE_MS } from '../../lib/firstRunShowcaseClips';
import { t } from '../../lib/i18n';
import { CinemaPosterImage } from '../cinema/CinemaPosterImage';
import { ds, type FeatureHue, featureHue } from '../../theme';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { OFFER, offerColors } from './offerPalette';

interface TourPage {
    readonly titleKey: Parameters<typeof t>[0];
    readonly bodyKey: Parameters<typeof t>[0];
    readonly hue: Extract<FeatureHue, 'iris' | 'sky' | 'rose'>;
    /** The film of the tool being used. A page without one shows the posters of titles people can watch. */
    readonly film?: string;
}

const PAGES: readonly TourPage[] = [
    { titleKey: 'paywallOffer.guide.studio', bodyKey: 'paywallOffer.guide.studioBody', hue: 'iris', film: 'edit-music' },
    { titleKey: 'tabs.editor', bodyKey: 'paywallOffer.guide.editingBody', hue: 'sky', film: 'edit-a-video' },
    { titleKey: 'menu.cinema', bodyKey: 'paywallOffer.guide.streamingBody', hue: 'rose' },
];
// Small enough that the plans start on the first screen of a phone.
const FILM_HEIGHT_SHARE = 0.24;

/** Whether the tour may move by itself: never with a screen reader, Reduce Motion, or before both are known. */
function useMayMove(): boolean {
    const reduced = useReducedMotionResolved();
    const [reader, setReader] = useState(true);
    useEffect(() => {
        let live = true;
        const sub = AccessibilityInfo.addEventListener('screenReaderChanged', on => { live = false; setReader(on); });
        AccessibilityInfo.isScreenReaderEnabled().then(on => { if (live) setReader(on); }, () => undefined);
        return () => { live = false; sub.remove(); };
    }, []);
    return reduced === false && !reader;
}

// Three pages the person can swipe, one tool each, while the plans and the button below stay where they are. It moves on
// after one film, counted from its first picture, until the person touches it. Pages run left to right in every language, like their films.
export function FeatureTour({ presented, width }: { presented: boolean; width: number }) {
    const styles = useThemedStyles(sheets);
    const { height } = useWindowDimensions();
    const mayMove = useMayMove();
    const [page, setPage] = useState(0);
    const [touched, setTouched] = useState(false);
    const [begun, setBegun] = useState<readonly number[]>([]);
    const pager = useRef<ComponentRef<typeof ScrollView>>(null);
    const moving = presented && mayMove && !touched;
    // A film that is still loading gets one more film's time, then the tour goes on without it.
    const stay = PAGES[page].film && !begun.includes(page) ? GOAL_PREVIEW_CYCLE_MS * 2 : GOAL_PREVIEW_CYCLE_MS;
    const open = (next: number) => { setTouched(true); setPage(next); pager.current?.scrollTo({ x: next * width, animated: mayMove }); };
    useEffect(() => {
        if (!moving) return;
        const next = (page + 1) % PAGES.length;
        const timer = setTimeout(() => { setPage(next); pager.current?.scrollTo({ x: next * width, animated: true }); }, stay);
        return () => clearTimeout(timer);
    }, [moving, page, stay, width]);
    // A turned phone keeps the page it was on.
    const shown = useRef(page);
    useEffect(() => { shown.current = page; }, [page]);
    useEffect(() => { pager.current?.scrollTo({ x: shown.current * width, animated: false }); }, [width]);
    const frame = { maxWidth: height * FILM_HEIGHT_SHARE * FIRST_RUN_PREVIEW_ASPECT_RATIO };
    return <View testID="feature-tour" style={styles.tour} onTouchStart={() => setTouched(true)}>
        <ScrollView ref={pager} testID="tour-pages" horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={styles.pager}
            onMomentumScrollEnd={event => setPage(Math.min(PAGES.length - 1, Math.max(0, Math.round(event.nativeEvent.contentOffset.x / width))))}>
            {PAGES.map(({ titleKey, bodyKey, film }, index) => <View key={titleKey} testID={`tour-page-${index}`} style={[styles.page, { width }]}
                accessibilityElementsHidden={index !== page} importantForAccessibility={index === page ? 'auto' : 'no-hide-descendants'}>
                <View style={[styles.frame, frame]}>
                    {film ? <GoalPreviewStage firstRun lockedClipId={film} presented={presented && index === page}
                        onFirstFrame={() => setBegun(pages => pages.includes(index) ? pages : [...pages, index])} /> : <Posters />}
                </View>
                <View style={styles.words}>
                    <Text maxFontSizeMultiplier={0} variant="title3" accessibilityRole="header" style={styles.fg}>{t(titleKey)}</Text>
                    <Text maxFontSizeMultiplier={0} variant="callout" style={styles.secondary}>{t(bodyKey)}</Text>
                </View>
            </View>)}
        </ScrollView>
        <View accessibilityRole="tablist" style={styles.bars}>
            {PAGES.map(({ titleKey, hue }, index) => <Pressable key={titleKey} accessibilityRole="tab" accessibilityLabel={t(titleKey)} accessibilityState={{ selected: index === page }}
                style={styles.bar} onPress={() => open(index)}>
                <View style={[styles.line, index === page && styles[hue]]} />
            </Pressable>)}
        </View>
    </View>;
}

function Posters() {
    const styles = useThemedStyles(sheets);
    return <View style={styles.posters} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Object.keys(CURATED_POSTERS).map(id => <CinemaPosterImage key={id} id={id} style={styles.poster} />)}
    </View>;
}

const sheets = themedStyles((p, _textSize, scheme) => {
    const c = offerColors(p);
    return {
        tour: { gap: ds.space.sm },
        pager: { direction: 'ltr', flexGrow: 0 },
        page: { gap: ds.space.sm },
        frame: { width: '100%', alignSelf: 'center' },
        words: { gap: ds.space.xs, direction: I18nManager.isRTL ? 'rtl' : 'ltr' },
        posters: { aspectRatio: FIRST_RUN_PREVIEW_ASPECT_RATIO, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignContent: 'space-between' },
        poster: { width: '49%', height: '48.5%', aspectRatio: undefined, borderRadius: ds.radius.sm },
        // The row is as tall as a finger needs and gives the empty part back to the layout around it.
        bars: { direction: 'ltr', flexDirection: 'row', gap: ds.space.sm, marginVertical: -ds.space.lg },
        bar: { flex: 1, height: OFFER.target, justifyContent: 'center' },
        line: { height: ds.space.xs, borderRadius: ds.radius.pill, backgroundColor: c.outline },
        iris: { backgroundColor: featureHue('iris', scheme).ink },
        sky: { backgroundColor: featureHue('sky', scheme).ink },
        rose: { backgroundColor: featureHue('rose', scheme).ink },
        fg: { color: c.fg },
        secondary: { color: c.secondary },
    };
});

import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, View } from 'react-native';
import { AudioTemplateCard } from '../templates/AudioTemplateCard';
import { PresetCard } from './PresetCard';
import { priceLines } from '../../lib/catalogPages';
import { isDirectTemplate, packFullRows, priceOfDirect } from '../../lib/exploreTemplates';
import { presetPrice, type Preset } from '../../lib/presets';
import { useSwapPrices, withSwapOffer } from '../../lib/templateSwap/prices';
import { useRowMoving, useRowNear, type RowsOnScreen } from '../../lib/useRowsOnScreen';
import type { AudioTemplate } from '../../lib/audioTemplates';
import type { CatalogModel } from '../../lib/media';
import { themedStyles, useThemedStyles } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';

// Explore's template grid. Audio templates are full-width rows with a small play tile; every other template is a poster
// card, and a video one plays its preview on the poster while the tile is on screen. Everything stops when the screen
// loses focus or the app goes to the background.
interface ExploreTemplateGridProps {
    readonly shown: readonly Preset[];
    readonly audio: readonly AudioTemplate[];
    readonly models: ReadonlyMap<string, CatalogModel>;
    /** The scroll this grid sits directly in. */
    readonly onScreen: RowsOnScreen;
    onOpen(preset: Preset): void;
}

const AUDIO_PREFIX = 'audio:';
const AUTOPLAY_TILES = 8;
const GRID = 'template-grid';
// A poster is loaded, and held, only this many screens either side of what is showing.
const POSTER_SCREENS = 2;
const NONE: ReadonlySet<string> = new Set();

const flip = (current: ReadonlySet<string>, id: string): ReadonlySet<string> => new Set(current.has(id) ? [...current].filter((other) => other !== id) : [...current, id]);

export function ExploreTemplateGrid({ shown, audio, models, onScreen, onOpen }: ExploreTemplateGridProps) {
    const styles = useThemedStyles(sheets);
    const reduced = useReducedMotion();
    const [playing, setPlaying] = useState<string | null>(null);
    // `flipped` holds the tiles the user changed: an autoplaying tile they paused, or any other they started.
    const [flipped, setFlipped] = useState(NONE);
    const swaps = useSwapPrices();
    const audioById = useMemo(() => new Map(audio.map((a) => [AUDIO_PREFIX + a.id, a])), [audio]);
    const rows = useMemo(() => packFullRows(shown, (preset) => audioById.has(preset.id)), [shown, audioById]);
    // Video previews start by themselves (muted, looping) on the first tiles; a tap pauses or resumes one. Capped so a long
    // grid never holds dozens of players. Audio samples, and everything with Reduce Motion on, wait for a tap.
    const autoplayIds = useMemo(() => reduced ? NONE : new Set(rows.filter((preset) => !audioById.has(preset.id) && preset.previewUrl).slice(0, AUTOPLAY_TILES).map((preset) => preset.id)), [rows, audioById, reduced]);
    // A flip is measured against the default, so a new default (filter, search, reload) starts the flips again.
    useEffect(() => { setFlipped(NONE); }, [autoplayIds]);
    useFocusEffect(useCallback(() => () => setPlaying(null), []));
    useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => { if (state !== 'active') setPlaying(null); });
        return () => sub.remove();
    }, []);
    // A live person swap shows the swap offer, the price its screen charges.
    const offers = useMemo(() => new Map(rows.map((preset) => {
        const swap = withSwapOffer(preset, swaps, models);
        return [preset.id, { preset: swap.preset, price: swap.credits !== null ? presetPrice(swap.preset) : isDirectTemplate(preset.id) ? priceOfDirect(preset, models) : presetPrice(preset) }];
    })), [rows, swaps, models]);
    const open = useCallback((preset: Preset) => { setPlaying(null); onOpen(preset); }, [onOpen]);
    const onSample = useCallback((id: string) => setPlaying((current) => (current === id ? null : id)), []);
    const onPreview = useCallback((id: string) => setFlipped((current) => flip(current, id)), []);
    const onLayout = useMemo(() => onScreen.onRow(GRID), [onScreen]);
    return (
        <View style={styles.grid} onLayout={onLayout}>
            {rows.map((preset) => {
                const track = audioById.get(preset.id);
                if (track) {
                    const model = models.get(track.modelId);
                    return <AudioTile key={preset.id} preset={preset} track={track} credits={model ? priceLines(model)[0]?.credits : undefined}
                        playing={playing === preset.id} onSample={onSample} onOpen={open} />;
                }
                const offer = offers.get(preset.id);
                return <PresetTile key={preset.id} template={preset} offer={offer?.preset ?? preset} price={offer?.price ?? ''} onScreen={onScreen}
                    wanted={autoplayIds.has(preset.id) !== flipped.has(preset.id)} onPreview={onPreview} onOpen={open} />;
            })}
        </View>
    );
}

// Each tile is drawn again only when its own words change or it comes on or goes off screen, so typing in the search box
// does not redraw the grid.
const PresetTile = memo(function PresetTile({ template, offer, price, wanted, onScreen, onPreview, onOpen }: {
    readonly template: Preset; readonly offer: Preset; readonly price: string; readonly wanted: boolean; readonly onScreen: RowsOnScreen;
    onPreview(id: string): void; onOpen(preset: Preset): void;
}) {
    const row = `tile:${template.id}`;
    const moving = useRowMoving(onScreen, row);
    const near = useRowNear(onScreen, row, POSTER_SCREENS);
    const onLayout = useMemo(() => onScreen.onRow(row, GRID), [onScreen, row]);
    return <PresetCard preset={offer} price={price} posterShown={near} playing={wanted && moving} onLayout={onLayout}
        onPlay={() => onPreview(template.id)} onOpen={() => onOpen(template)} />;
});

const AudioTile = memo(function AudioTile({ preset, track, credits, playing, onSample, onOpen }: {
    readonly preset: Preset; readonly track: AudioTemplate; readonly credits?: number; readonly playing: boolean;
    onSample(id: string): void; onOpen(preset: Preset): void;
}) {
    const styles = useThemedStyles(sheets);
    return <AudioTemplateCard template={track} style={styles.row} credits={credits} playing={playing} onPlay={() => onSample(preset.id)} onOpen={() => onOpen(preset)} />;
});

const sheets = themedStyles(() => ({
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
    row: { width: '100%' },
}));

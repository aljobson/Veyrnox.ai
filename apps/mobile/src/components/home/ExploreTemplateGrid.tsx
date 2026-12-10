import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, View } from 'react-native';
import { AudioTemplateCard } from '../templates/AudioTemplateCard';
import { PresetCard } from './PresetCard';
import { priceLines } from '../../lib/catalogPages';
import { isDirectTemplate, packFullRows, priceOfDirect } from '../../lib/exploreTemplates';
import { presetPrice, type Preset } from '../../lib/presets';
import { useSwapPrices, withSwapOffer } from '../../lib/templateSwap/prices';
import type { AudioTemplate } from '../../lib/audioTemplates';
import type { CatalogModel } from '../../lib/media';
import { themedStyles, useThemedStyles } from '../ui';

// Explore's template grid. Audio templates are full-width rows with a small play tile; every other template is a poster
// card, and a video one plays its preview on the poster. One preview plays at a time, and it stops when the screen loses
// focus or the app goes to the background.
interface ExploreTemplateGridProps {
    readonly shown: readonly Preset[];
    readonly audio: readonly AudioTemplate[];
    readonly models: ReadonlyMap<string, CatalogModel>;
    onOpen(preset: Preset): void;
}

const AUDIO_PREFIX = 'audio:';
const AUTOPLAY_TILES = 8;

export function ExploreTemplateGrid({ shown, audio, models, onOpen }: ExploreTemplateGridProps) {
    const styles = useThemedStyles(sheets);
    const [playing, setPlaying] = useState<string | null>(null);
    // Video previews start by themselves (muted, looping) on the first tiles; a tap pauses or resumes one. Capped so a long
    // grid never holds dozens of players. Audio samples still wait for a tap.
    const [paused, setPaused] = useState<ReadonlySet<string>>(new Set()), [focused, setFocused] = useState(true), [appActive, setAppActive] = useState(true);
    const swaps = useSwapPrices();
    const audioById = useMemo(() => new Map(audio.map((a) => [AUDIO_PREFIX + a.id, a])), [audio]);
    const rows = useMemo(() => packFullRows(shown, (preset) => audioById.has(preset.id)), [shown, audioById]);
    const autoplayIds = useMemo(() => new Set(rows.filter((preset) => !audioById.has(preset.id) && preset.previewUrl).slice(0, AUTOPLAY_TILES).map((preset) => preset.id)), [rows, audioById]);
    // `paused` holds the tiles the user flipped: an autoplaying tile they paused, or a tile past the autoplay cap they started.
    const previewing = (id: string) => focused && appActive && autoplayIds.has(id) !== paused.has(id);
    // A flip is measured against the default, so a new default (filter, search, reload) starts the flips again.
    useEffect(() => { setPaused(new Set()); }, [autoplayIds]);
    const togglePreview = (id: string) => setPaused((current) => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
    useFocusEffect(useCallback(() => { setFocused(true); return () => { setFocused(false); setPlaying(null); }; }, []));
    useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => { setAppActive(state === 'active'); if (state !== 'active') setPlaying(null); });
        return () => sub.remove();
    }, []);
    const open = (preset: Preset) => { setPlaying(null); onOpen(preset); };
    const toggle = (id: string) => setPlaying((current) => (current === id ? null : id));
    return (
        <View style={styles.grid}>
            {rows.map((preset) => {
                const track = audioById.get(preset.id);
                if (track) {
                    const model = models.get(track.modelId);
                    return <AudioTemplateCard key={preset.id} template={track} style={styles.row} credits={model ? priceLines(model)[0]?.credits : undefined}
                        playing={playing === preset.id} onPlay={() => toggle(preset.id)} onOpen={() => open(preset)} />;
                }
                // A live person swap shows the swap offer, the price its screen charges.
                const swap = withSwapOffer(preset, swaps, models);
                const price = swap.credits !== null ? presetPrice(swap.preset) : isDirectTemplate(preset.id) ? priceOfDirect(preset, models) : presetPrice(preset);
                return <PresetCard key={preset.id} preset={swap.preset} price={price} onOpen={() => open(preset)}
                    playing={previewing(preset.id)} onPlay={() => togglePreview(preset.id)} />;
            })}
        </View>
    );
}

const sheets = themedStyles(() => ({
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
    row: { width: '100%' },
}));

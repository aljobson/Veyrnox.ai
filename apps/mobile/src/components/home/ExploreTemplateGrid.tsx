import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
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
import { useOnScreen } from '../../lib/useOnScreen';

// Explore's template grid. Audio templates are full-width rows with a small play tile; every other template is a poster
// card, and a video one plays its preview on the poster while it is scrolled into view. Previews stop when the screen loses
// focus or the app goes to the background, and at most MAX_PLAYING play at once (iOS decodes only a few videos together).
interface ExploreTemplateGridProps {
    readonly shown: readonly Preset[];
    readonly audio: readonly AudioTemplate[];
    readonly models: ReadonlyMap<string, CatalogModel>;
    onOpen(preset: Preset): void;
}

const AUDIO_PREFIX = 'audio:';
const MAX_PLAYING = 6;

export function ExploreTemplateGrid({ shown, audio, models, onOpen }: ExploreTemplateGridProps) {
    const styles = useThemedStyles(sheets);
    const [playing, setPlaying] = useState<string | null>(null);
    // Video previews start by themselves (muted, looping) on the first tiles; a tap pauses or resumes one. Capped so a long
    // grid never holds dozens of players. Audio samples still wait for a tap.
    const [paused, setPaused] = useState<ReadonlySet<string>>(new Set()), [focused, setFocused] = useState(true), [appActive, setAppActive] = useState(true);
    const swaps = useSwapPrices();
    const audioById = useMemo(() => new Map(audio.map((a) => [AUDIO_PREFIX + a.id, a])), [audio]);
    const rows = useMemo(() => packFullRows(shown, (preset) => audioById.has(preset.id)), [shown, audioById]);
    const [onScreenIds, setOnScreenIds] = useState<ReadonlySet<string>>(new Set());
    const reportOnScreen = useCallback((id: string, on: boolean) => setOnScreenIds((current) => (current.has(id) === on ? current : on ? new Set(current).add(id) : new Set([...current].filter((other) => other !== id)))), []);
    const playingIds = useMemo(() => new Set(rows.filter((preset) => onScreenIds.has(preset.id)).slice(0, MAX_PLAYING).map((preset) => preset.id)), [rows, onScreenIds]);
    const previewing = (id: string) => focused && appActive && playingIds.has(id) && !paused.has(id);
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
                return <PreviewTile key={preset.id} id={preset.id} watch={focused && appActive && !!preset.previewUrl} onScreen={reportOnScreen} style={styles.tile}>
                    <PresetCard fill preset={swap.preset} price={price} onOpen={() => open(preset)}
                        playing={previewing(preset.id)} onPlay={() => togglePreview(preset.id)} />
                </PreviewTile>;
            })}
        </View>
    );
}

// Reports whether its tile is inside the window; the grid turns that into which previews play.
function PreviewTile({ id, watch, onScreen, style, children }: { readonly id: string; readonly watch: boolean; onScreen(id: string, on: boolean): void; readonly style: object; readonly children: ReactNode }) {
    const ref = useRef<ComponentRef<typeof View>>(null), visible = useOnScreen(ref, watch);
    useEffect(() => { onScreen(id, visible); return () => onScreen(id, false); }, [id, visible, onScreen]);
    return <View ref={ref} collapsable={false} style={style}>{children}</View>;
}

const sheets = themedStyles(() => ({
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
    row: { width: '100%' },
    tile: { width: '48.4%' },
}));

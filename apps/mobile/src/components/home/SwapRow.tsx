import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, Pressable, ScrollView, View } from 'react-native';
import { TemplateVideoLayer } from '../templates/TemplatePreviewControls';
import { rawText } from '../../lib/i18n/translate';
import { t } from '../../lib/i18n';
import { swapRowPoster, useSwapRow, type SwapRowCard } from '../../lib/templateSwap/row';
import { Text } from '../ui';
import { emitScrollTick, scrollTicker, useOnScreen } from '../../lib/useOnScreen';
// "Put yourself in": swap templates the server says are live. Renders nothing otherwise, so the home is unchanged with the switch off.
// A card plays its preview by itself (muted, looping) over the poster while it is scrolled into view; a clip that cannot load keeps the poster.
const ratio = (value: string) => { const m = /^\s*(\d+)\s*[/:]\s*(\d+)\s*$/.exec(value); return m && Number(m[2]) > 0 ? Math.min(16 / 9, Math.max(9 / 16, Number(m[1]) / Number(m[2]))) : 9 / 16; };
const title = (name: string) => name.toLowerCase().replace(/(^|\s)(\S)/g, (_, space: string, letter: string) => space + letter.toUpperCase());
function SwapCard({ card, url, playable, onPress, onFail }: { readonly card: SwapRowCard; readonly url: string | undefined; readonly playable: boolean; onPress(): void; onFail(): void }) {
    const ref = useRef<ComponentRef<typeof View>>(null), onScreen = useOnScreen(ref, playable && !!url);
    return <Pressable accessibilityRole="button" accessibilityLabel={`${rawText(title(card.name))}, ${t('presets.swap.price', { credits: card.credits })}`} onPress={onPress} style={{ width: 150, gap: 6 }}>
        <View ref={ref} collapsable={false} style={{ width: 150, aspectRatio: ratio(card.aspectRatio), borderRadius: 12, overflow: 'hidden' }}>
            <Image source={{ uri: swapRowPoster(card.poster) }} cachePolicy="memory" contentFit="cover" accessible={false} style={{ width: '100%', height: '100%' }} />
            {url && playable && onScreen ? <TemplateVideoLayer url={url} onFail={onFail} /> : null}
        </View>
        <Text variant="bodyStrong" numberOfLines={2}>{rawText(title(card.name))}</Text>
        <Text variant="caption" tone="warning">{t('presets.swap.price', { credits: card.credits })}</Text>
    </Pressable>;
}
export function SwapRow({ previews }: { readonly previews?: ReadonlyMap<string, string> }) {
    const cards = useSwapRow(), router = useRouter(), tick = useRef(scrollTicker()).current;
    const [focused, setFocused] = useState(true), [appActive, setAppActive] = useState(AppState.currentState === 'active'), [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
    useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
    useEffect(() => { setAppActive(AppState.currentState === 'active'); const sub = AppState.addEventListener('change', state => setAppActive(state === 'active')); return () => sub.remove(); }, []);
    if (!cards.length) return null;
    return <View style={{ gap: 12 }}>
        <Text variant="title2" accessibilityRole="header">{t('presets.swap.title')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }} scrollEventThrottle={64} onScroll={tick} onMomentumScrollEnd={emitScrollTick}>
            {cards.map(card => <SwapCard key={card.id} card={card} url={previews?.get(card.id)} playable={focused && appActive && !failed.has(card.id)}
                onPress={() => router.push({ pathname: '/templates/[id]', params: { id: card.id } })} onFail={() => setFailed(current => new Set(current).add(card.id))} />)}
        </ScrollView>
    </View>;
}

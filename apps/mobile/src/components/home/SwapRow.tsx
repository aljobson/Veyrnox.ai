import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, View } from 'react-native';
import { TemplatePlayButton, TemplateVideoLayer } from '../templates/TemplatePreviewControls';
import { rawText } from '../../lib/i18n/translate';
import { t } from '../../lib/i18n';
import { swapRowPoster, useSwapRow } from '../../lib/templateSwap/row';
import { Text } from '../ui';
// "Put yourself in": swap templates the server says are live. Renders nothing otherwise, so the home is unchanged with the switch off.
// A swap template is not in the presets list, so its clip is the card's own `video` path. The first cards play their preview by themselves (muted, looping) over the poster while the home is on screen; a clip that cannot load keeps the poster.
const AUTOPLAY_CARDS = 4;
const ratio = (value: string) => { const m = /^\s*(\d+)\s*[/:]\s*(\d+)\s*$/.exec(value); return m && Number(m[2]) > 0 ? Math.min(16 / 9, Math.max(9 / 16, Number(m[1]) / Number(m[2]))) : 9 / 16; };
const title = (name: string) => name.toLowerCase().replace(/(^|\s)(\S)/g, (_, space: string, letter: string) => space + letter.toUpperCase());
export function SwapRow({ previews }: { readonly previews?: ReadonlyMap<string, string> }) {
    const cards = useSwapRow(), router = useRouter();
    const [focused, setFocused] = useState(true), [appActive, setAppActive] = useState(AppState.currentState === 'active'), [failed, setFailed] = useState<ReadonlySet<string>>(new Set()), [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
    useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
    useEffect(() => { setAppActive(AppState.currentState === 'active'); const sub = AppState.addEventListener('change', state => setAppActive(state === 'active')); return () => sub.remove(); }, []);
    if (!cards.length) return null;
    return <View style={{ gap: 12 }}>
        <Text variant="title2" accessibilityRole="header">{t('presets.swap.title')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {cards.map((card, index) => {
                const src = card.video ? swapRowPoster(card.video) : previews?.get(card.id);
                // The first cards start by themselves; a tap on the play button pauses one, or starts any other.
                const playing = !!src && !failed.has(card.id) && focused && appActive && ((index < AUTOPLAY_CARDS) !== flipped.has(card.id));
                const flip = () => setFlipped(current => { const next = new Set(current); if (!next.delete(card.id)) next.add(card.id); return next; });
                return <View key={card.id} style={{ width: 150 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel={`${rawText(title(card.name))}, ${t('presets.swap.price', { credits: card.credits })}`}
                        onPress={() => router.push({ pathname: '/templates/[id]', params: { id: card.id } })} style={{ width: 150, gap: 6 }}>
                        <View style={{ width: 150, aspectRatio: ratio(card.aspectRatio), borderRadius: 12, overflow: 'hidden' }}>
                            <Image source={{ uri: swapRowPoster(card.poster) }} cachePolicy="memory-disk" contentFit="cover" accessible={false} style={{ width: '100%', height: '100%' }} />
                            {playing && src ? <TemplateVideoLayer url={src} onFail={() => setFailed(current => new Set(current).add(card.id))} /> : null}
                        </View>
                        <Text variant="bodyStrong" numberOfLines={2}>{rawText(title(card.name))}</Text>
                        <Text variant="caption" tone="warning">{t('presets.swap.price', { credits: card.credits })}</Text>
                    </Pressable>
                    {src && !failed.has(card.id) ? <TemplatePlayButton title={title(card.name)} playing={playing} onPress={flip} /> : null}
                </View>;
            })}
        </ScrollView>
    </View>;
}

import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { TemplatePlayButton, TemplateVideoLayer } from '../templates/TemplatePreviewControls';
import { rawText } from '../../lib/i18n/translate';
import { t } from '../../lib/i18n';
import { swapRowPoster, useSwapRow } from '../../lib/templateSwap/row';
import { Text } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';
// "Put yourself in": swap templates the server says are live. Renders nothing otherwise, so the home is unchanged with the switch off.
// A swap template is not in the presets list, so its clip is the card's own `video` path. The first cards play their preview by themselves (muted, looping) over the poster while the row is on screen (`moving`), unless Reduce Motion is on; a clip that cannot load keeps the poster.
const AUTOPLAY_CARDS = 4;
const ratio = (value: string) => { const m = /^\s*(\d+)\s*[/:]\s*(\d+)\s*$/.exec(value); return m && Number(m[2]) > 0 ? Math.min(16 / 9, Math.max(9 / 16, Number(m[1]) / Number(m[2]))) : 9 / 16; };
const title = (name: string) => name.toLowerCase().replace(/(^|\s)(\S)/g, (_, space: string, letter: string) => space + letter.toUpperCase());
export function SwapRow({ previews, moving, onLayout }: { readonly previews?: ReadonlyMap<string, string>; readonly moving: boolean; onLayout(event: LayoutChangeEvent): void }) {
    const cards = useSwapRow(), router = useRouter(), reduced = useReducedMotion();
    const [failed, setFailed] = useState<ReadonlySet<string>>(new Set()), [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
    // A flip is measured against the default, so a change of Reduce Motion starts the flips again.
    useEffect(() => { setFlipped(current => current.size ? new Set() : current); }, [reduced]);
    if (!cards.length) return null;
    return <View style={{ gap: 12 }} onLayout={onLayout}>
        <Text variant="title2" accessibilityRole="header">{t('presets.swap.title')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {cards.map((card, index) => {
                const src = card.video ? swapRowPoster(card.video) : previews?.get(card.id);
                // The first cards start by themselves; a tap on the play button pauses one, or starts any other.
                const playing = !!src && !failed.has(card.id) && moving && ((!reduced && index < AUTOPLAY_CARDS) !== flipped.has(card.id));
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

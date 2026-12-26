import { Image } from 'expo-image';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { motionPosterUrl, motionRatio, motionVideoUrl, type MotionOffer, type MotionTemplate } from '../../lib/motionTemplates';
import { ds } from '../../theme';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { TemplatePlayButton, TemplateVideoLayer } from './TemplatePreviewControls';

// A motion template: its clip over its picture, its name and what all its shots cost. `ratio` gives a row of cards one shape.
export function MotionTemplateCard({ item, offer, playing, ratio, style, onPlay, onOpen }: {
    readonly item: MotionTemplate; readonly offer: MotionOffer | null; readonly playing: boolean;
    readonly ratio?: number; readonly style?: StyleProp<ViewStyle>;
    onPlay(): void; onOpen(): void;
}) {
    const styles = useThemedStyles(sheets);
    const price = offer ? t('motionTemplates.price', { count: item.steps.length, credits: offer.total }) : null;
    return <View style={style}>
        <Pressable accessibilityRole="button" accessibilityLabel={rawText(price ? `${item.name}, ${price}` : item.name)} onPress={onOpen}
            style={({ pressed }) => [styles.open, pressed && styles.pressed]}>
            <View style={[styles.preview, { aspectRatio: ratio ?? motionRatio(item) }]}>
                <Image source={{ uri: motionPosterUrl(item.id) }} contentFit="cover" cachePolicy="memory-disk" accessible={false} style={styles.fill} />
                {playing ? <TemplateVideoLayer url={motionVideoUrl(item.id)} onFail={onPlay} /> : null}
            </View>
            <Text variant="bodyStrong" numberOfLines={2}>{rawText(item.name)}</Text>
            {price ? <Text variant="caption" tone="warning">{price}</Text> : null}
        </Pressable>
        <TemplatePlayButton title={item.name} playing={playing} onPress={onPlay} />
    </View>;
}

const sheets = themedStyles((p) => ({
    open: { gap: ds.space.xs },
    pressed: { opacity: 0.8 },
    preview: { width: '100%', overflow: 'hidden', borderRadius: ds.radius.sm, backgroundColor: p.bgElevated2 },
    fill: { width: '100%', height: '100%' },
}));

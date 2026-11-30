import { Image } from 'expo-image';
import { View } from 'react-native';
import { ds } from '../../theme';
import { t } from '../../lib/i18n';
import { Text, themedStyles, useThemedStyles } from '../ui';

// Bundled, so the first screen needs no network for its picture. Our own drawings of the example prompts (ADR-0380).
const ARTWORK = {
    image: require('../../../assets/first-run/first-run-image.webp'),
    video: require('../../../assets/first-run/first-run-video.webp'),
} as const;
export type ArtworkKind = keyof typeof ARTWORK;
export const artworkKind = (kind: string | null): ArtworkKind | null => (kind === 'image' || kind === 'video' ? kind : null);

/** The picture for the chosen kind. An illustration of the example prompt, not a model's output. */
export function CreateArtwork({ kind }: { kind: ArtworkKind }) {
    const s = useThemedStyles(sheets);
    return (
        <View testID={`create-artwork-${kind}`} style={s.frame}>
            <Image source={ARTWORK[kind]} style={s.picture} contentFit="cover" accessible={false} accessibilityIgnoresInvertColors />
            <Text variant="caption" tone="secondary" style={s.caption}>{t('create.receipt.artwork')}</Text>
        </View>
    );
}

const sheets = themedStyles((p) => ({
    frame: { borderRadius: ds.radius.lg, overflow: 'hidden', backgroundColor: p.bgElevated1 },
    picture: { width: '100%', aspectRatio: 16 / 9 },
    caption: { paddingHorizontal: ds.space.md, paddingVertical: ds.space.sm },
}));

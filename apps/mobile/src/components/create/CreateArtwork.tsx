import { Image } from 'expo-image';
import { View } from 'react-native';
import { ds } from '../../theme';
import { t } from '../../lib/i18n';
import { Text, themedStyles, useThemedStyles } from '../ui';

// Bundled, so the first screen needs no network for its picture. Real results of the example prompts (ADR-0380).
const ARTWORK = {
    image: { source: require('../../../assets/first-run/first-run-image.webp'), model: 'Nano Banana Pro' },
    video: { source: require('../../../assets/first-run/first-run-video.webp'), model: 'Veo 3.1 Fast' },
} as const;
export type ArtworkKind = keyof typeof ARTWORK;
export const artworkKind = (kind: string | null): ArtworkKind | null => (kind === 'image' || kind === 'video' ? kind : null);
/** The sample only when the chosen model made it: under any other model it would promise a look that model may not give
 * (QA 2026-12-06: "Made with Nano Banana Pro" under Sana v1.5). No sample for that model, no picture. */
export function sampleFor(kind: string | null, modelName: string | null | undefined): ArtworkKind | null {
    const own = artworkKind(kind);
    return own && modelName?.trim().toLowerCase() === ARTWORK[own].model.toLowerCase() ? own : null;
}

/** The picture for the chosen kind. Captioned as an example with the model that made it: the form's own model may be
 * another one (paid QA 2026-12-06 saw "Made with Nano Banana Pro" under a Sana picker). */
export function CreateArtwork({ kind }: { kind: ArtworkKind }) {
    const s = useThemedStyles(sheets);
    return (
        <View testID={`create-artwork-${kind}`} style={s.frame}>
            <Image source={ARTWORK[kind].source} style={s.picture} contentFit="cover" accessible={false} accessibilityIgnoresInvertColors />
            <Text variant="caption" tone="secondary" style={s.caption}>{t('create.receipt.artwork', { model: ARTWORK[kind].model })}</Text>
        </View>
    );
}

const sheets = themedStyles((p) => ({
    frame: { borderRadius: ds.radius.lg, overflow: 'hidden', backgroundColor: p.bgElevated1 },
    picture: { width: '100%', aspectRatio: 16 / 9 },
    caption: { paddingHorizontal: ds.space.md, paddingVertical: ds.space.sm },
}));

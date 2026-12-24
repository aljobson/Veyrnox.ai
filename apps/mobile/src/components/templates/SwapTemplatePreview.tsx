import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Image } from 'expo-image';
import { rawText } from '../../lib/i18n/translate';
import { Text } from '../ui';
import { useSwapPreview } from '../../lib/templateSwap/preview';

// Loaded only when a swap template has a video clip, keeping lightweight poster-only imports/tests fast.
function SwapVideoLayer(props: { readonly url: string; readonly posterUrl: string | null; readonly title: string; readonly aspectRatio: number }) {
    const { TemplateAutoPreview } = require('./TemplateAutoPreview') as typeof import('./TemplateAutoPreview');
    return <TemplateAutoPreview {...props} />;
}

// The swap template's live preview, pinned above the composer. Loading shows a spinner in a box of the right shape;
// a video plays muted/looped over its poster so the chosen template is always real and visible during photo attach & Generate.
export function SwapTemplatePreview({ id, title, previewUrl, pinned = false }: { id: string; title?: string; previewUrl?: string | null; pinned?: boolean }) {
    const preview = useSwapPreview(id), [failed, setFailed] = useState<string | null>(null);
    if (preview === null) return null;
    const ratio = preview?.ratio ?? 9 / 16;
    const box = pinned
        ? { height: 210, maxWidth: '100%' as const, alignSelf: 'center' as const, aspectRatio: ratio, borderRadius: 14, overflow: 'hidden' as const }
        : { width: '100%' as const, maxWidth: 360, alignSelf: 'center' as const, aspectRatio: ratio, borderRadius: 16, overflow: 'hidden' as const };
    if (!preview) return <View style={box} accessibilityState={{ busy: true }}><ActivityIndicator /></View>;
    const videoUrl = preview.videoUrl ?? (previewUrl || undefined);
    const label = title || preview.title;
    return <><View style={box} testID={pinned ? 'swap-template-preview-pinned' : 'swap-template-preview'}>
        {videoUrl ? <SwapVideoLayer url={videoUrl} posterUrl={preview.posterUrl} title={label} aspectRatio={ratio} />
            : failed !== preview.posterUrl && <Image source={{ uri: preview.posterUrl }} cachePolicy="memory-disk" contentFit="cover" style={{ width: '100%', height: '100%' }}
                accessibilityLabel={rawText(label) || undefined} onError={() => setFailed(preview.posterUrl)} />}
    </View>{!title && preview.title ? <Text variant="title1" accessibilityRole="header">{preview.title}</Text> : null}</>;
}

import { Image } from 'expo-image';
import { View, useWindowDimensions } from 'react-native';
import { plural, t } from '../lib/i18n';
import { rawText } from '../lib/i18n/translate';
import type { CatalogModel } from '../lib/media';
import { useExampleCatalog } from '../lib/useExampleCatalog';
import { Text } from './ui';

export function GoalImageExample({ models }: { models?: CatalogModel[] }) {
    const firstRun = models === undefined;
    const stacked = useWindowDimensions().fontScale >= 1.6 || firstRun;
    const catalog = useExampleCatalog(firstRun);
    const cost = (models ?? catalog).find(m => !m.gated && m.id === 'nano-banana-pro-grsai')?.credits;
    const caption = [t('paywallOffer.example'), 'Nano Banana Pro', cost && Number.isSafeInteger(cost) && cost > 0 ? plural('library.cost', cost) : null].filter(Boolean).join(' · ');
    return <View testID="goal-image-example" accessible accessibilityRole="image"
        accessibilityLabel={[t('paywallOffer.cabin'), caption].join(' ')}
        style={{ flexDirection: stacked ? 'column' : 'row', alignItems: 'center', gap: 10 }}>
        <Image accessible={false} source={require('../../assets/first-run/first-run-image.webp')} contentFit="contain"
            style={firstRun ? { width: '100%', height: 220 } : { width: 88, height: 88, borderRadius: 16 }} />
        <Text testID="goal-image-example-caption" accessible={false} variant="footnote" maxFontSizeMultiplier={0} style={firstRun ? { flexShrink: 1 } : { flexShrink: 1, color: 'white' }}>{rawText(caption)}</Text>
    </View>;
}

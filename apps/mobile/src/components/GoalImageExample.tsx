import { Image } from 'expo-image';
import { View } from 'react-native';
import { plural, t } from '../lib/i18n';
import { rawText } from '../lib/i18n/translate';
import type { CatalogModel } from '../lib/media';
import { useExampleCatalog } from '../lib/useExampleCatalog';
import { Text } from './ui';

export function GoalImageExample({ models }: { models?: CatalogModel[] }) {
    const firstRun = models === undefined;
    const catalog = useExampleCatalog(firstRun);
    const cost = (models ?? catalog).find(m => !m.gated && m.id === 'nano-banana-pro-grsai')?.credits;
    const caption = [t('paywallOffer.example'), 'Nano Banana Pro', cost && Number.isSafeInteger(cost) && cost > 0 ? plural('library.cost', cost) : null].filter(Boolean).join(' · ');
    return <View style={{ flexDirection: firstRun ? 'column' : 'row', alignItems: 'center', gap: 10 }}>
        <Image accessible accessibilityLabel={t('paywallOffer.cabin')} source={require('../../assets/first-run/first-run-image.webp')} contentFit="contain"
            style={firstRun ? { width: '100%', height: 220 } : { width: 88, height: 88, borderRadius: 16 }} />
        <Text variant="footnote" maxFontSizeMultiplier={0} style={{ flexShrink: 1, color: firstRun ? undefined : 'white' }}>{rawText(caption)}</Text>
    </View>;
}

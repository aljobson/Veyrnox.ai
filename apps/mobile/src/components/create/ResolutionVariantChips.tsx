import { View } from 'react-native';

import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { estimateCredits, type CatalogModel } from '../../lib/media';
import { resolutionVariants } from '../../lib/modelVariants';
import { ds } from '../../theme';
import { Chip } from '../ui';

interface Props {
    readonly model: CatalogModel;
    readonly catalog: readonly CatalogModel[];
    readonly duration: number | null;
    readonly onPick: (id: string) => void;
    /** The receipt already shows the chosen one's price. */
    readonly hideSelectedPrice?: boolean;
}

export const hasResolutionVariants = (model: CatalogModel, catalog: readonly CatalogModel[]): boolean => resolutionVariants(model.id, catalog).length > 0;

/** "720p · 24 / 1080p · 32": switches between two catalog models that differ in resolution. Prices are the catalog's. */
export function ResolutionVariantChips({ model, catalog, duration, onPick, hideSelectedPrice = false }: Props) {
    const variants = resolutionVariants(model.id, catalog);
    if (variants.length === 0) return null;
    return (
        <View accessibilityRole="radiogroup" accessibilityLabel={t('opt.resolution')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm }}>
            {variants.map((variant) => {
                const label = hideSelectedPrice && variant.model.id === model.id ? variant.label : `${variant.label} · ${estimateCredits(variant.model, duration)}`;
                return (
                    <Chip key={variant.model.id} label={label} accessibilityLabel={rawText(label)} accessibilityRole="radio" accessibilityState={{ checked: variant.model.id === model.id }} selected={variant.model.id === model.id}
                        onPress={() => { if (variant.model.id !== model.id) onPick(variant.model.id); }} />
                );
            })}
        </View>
    );
}

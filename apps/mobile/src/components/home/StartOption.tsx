import { useWindowDimensions } from 'react-native';
import { rawText } from '../../lib/i18n/translate';
import { type Href, useRouter } from 'expo-router';
import type { MenuIcon } from '../../lib/menuIcons';
import { vividFromFeatureHue, type FeatureHue } from '../../theme';
import { VividCard } from '../ui';

const MAX_TILE_WIDTH = 240;

// One small tile in the home's row of destinations. What it does is the screen reader hint, not a second line on screen.
export function StartOption({ href, icon, hue, title, hint, style, onPress }: { href: Href; onPress?: () => void; icon: MenuIcon; hue: FeatureHue; title: string; hint: string; style: { width: number } }) {
    const router = useRouter();
    // Grows with the reader's text size, so a title never breaks inside a word.
    const width = Math.min(style.width * Math.max(1, useWindowDimensions().fontScale), MAX_TILE_WIDTH);
    return <VividCard
        hue={vividFromFeatureHue(hue)}
        icon={icon}
        title={title}
        layout="mini"
        accessibilityLabel={rawText(title)}
        accessibilityHint={rawText(hint)}
        style={{ flex: 0, width }}
        onPress={() => { onPress?.(); router.push(href); }}
    />;
}

import { rawText } from '../../lib/i18n/translate';
import { type Href, useRouter } from 'expo-router';
import type { MenuIcon } from '../../lib/menuIcons';
import { vividFromFeatureHue, type FeatureHue } from '../../theme';
import { VividCard } from '../ui';

// One small tile in the home's row of destinations. What it does is the screen reader hint, not a second line on screen.
export function StartOption({ href, icon, hue, title, hint, width, onPress }: { href: Href; onPress?: () => void; icon: MenuIcon; hue: FeatureHue; title: string; hint: string; width: number }) {
    const router = useRouter();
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

import { t } from '../i18n';
import { position } from '../beatNative/regionActions';
import type { Selection } from './types';

/** The song's own name. Parts that share a name also get their track and bar, so each button is different. */
export function sourceLabels(items: Selection[]): string[] {
    const name = (item: Selection) => item.asset.name.trim() || item.track.name;
    const count = new Map<string, number>();
    for (const item of items) count.set(name(item), (count.get(name(item)) ?? 0) + 1);
    return items.map(item => count.get(name(item)) === 1 ? name(item)
        : t('beatAi.source', { name: name(item), region: `${item.track.name} · ${position(item.region.start)}` }));
}

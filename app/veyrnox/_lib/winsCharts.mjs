// Figures for the "Creations by type" ring. Pure: no React and no reads.
const ORDER = ['image', 'video', 'audio', 'other'];
const CENTER = 92, RADIUS = 77, GAP = 2;
const whole = value => Number.isSafeInteger(value) && value >= 0;

/**
 * The counts in their fixed order. `complete` means every type has a whole number; `valid` means they also add up to
 * the total. `total` is null when it is missing, below the counts that did load, or a zero the counts do not confirm.
 */
export function winsMix(creations) {
    const counts = ORDER.map(key => ({ key, count: creations?.by_type?.[key] }));
    const complete = counts.every(part => whole(part.count));
    const loaded = counts.reduce((sum, part) => sum + (whole(part.count) ? part.count : 0), 0);
    const given = whole(creations?.total) ? creations.total : null;
    const valid = complete && given === loaded;
    const total = valid || given > loaded ? given : null;
    return { total, valid, complete, parts: counts.filter(part => whole(part.count) && (part.key !== 'other' || part.count > 0)) };
}

/** One decimal at most. A small part reads "<1%", and only the whole total reads 100%. */
export function shareLabel(count, total, locale) {
    const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
    if (count <= 0 || total <= 0) return percent.format(0);
    const share = count / total;
    if (share < 0.01) return `<${percent.format(0.01)}`;
    return percent.format(count === total ? 1 : Math.min(share, 0.999));
}

const point = fraction => {
    const angle = fraction * 2 * Math.PI;
    return `${(CENTER + RADIUS * Math.sin(angle)).toFixed(2)} ${(CENTER - RADIUS * Math.cos(angle)).toFixed(2)}`;
};

/** Arcs clockwise from 12 o'clock. `d` is null for a single type, which is a full ring. */
export function mixArcs(parts, total) {
    const shown = parts.filter(part => part.count > 0);
    if (shown.length === 1) return [{ key: shown[0].key, d: null }];
    const gap = GAP / (2 * Math.PI * RADIUS);
    return shown.map((part, index) => {
        const start = shown.slice(0, index).reduce((sum, item) => sum + item.count, 0) / total;
        const sweep = part.count / total;
        // The separator never takes more than half of a sliver.
        const end = start + sweep - Math.min(gap, sweep / 2);
        return { key: part.key, d: `M ${point(start)} A ${RADIUS} ${RADIUS} 0 ${end - start > 0.5 ? 1 : 0} 1 ${point(end)}` };
    });
}

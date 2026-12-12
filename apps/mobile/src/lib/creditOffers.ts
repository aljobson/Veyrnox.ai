import { t } from './i18n';
import type { DisplayPackage } from './billing';
import { kindOf, type CatalogModel } from './media';

/** A saving is never overstated: always rounded down. The small step keeps an exact percentage exact. */
const wholePercent = (share: number) => Math.floor(share * 100 + 1e-9);
function comparable(items: readonly DisplayPackage[]) {
    const currency = items[0]?.currencyCode;
    return !!currency && items.every(p => p.currencyCode === currency && typeof p.price === 'number' && Number.isFinite(p.price) && p.price > 0);
}
export function packRates(packs: readonly DisplayPackage[]): Map<string, number> | null {
    if (!comparable(packs) || packs.some(p => !p.credits || p.credits <= 0)) return null;
    return new Map(packs.map(p => [p.id, p.price! / p.credits!]));
}
export function bestPackId(packs: readonly DisplayPackage[]): string | null {
    const rates = packRates(packs);
    if (!rates || packs.length < 2) return null;
    const sorted = [...rates].sort((a, b) => a[1] - b[1]);
    return sorted[0][1] < sorted[1][1] && 1 - sorted[0][1] / sorted.at(-1)![1] >= 0.01 ? sorted[0][0] : null;
}
export function packSavingPercent(pack: DisplayPackage, packs: readonly DisplayPackage[]): number | null {
    const rates = packRates(packs);
    const rate = rates?.get(pack.id);
    return rates && rate ? wholePercent(1 - rate / Math.max(...rates.values())) : null;
}
export function subscriptionSavingPercent(plan: DisplayPackage, credits: number | undefined, packs: readonly DisplayPackage[]): number | null {
    const rates = packRates(packs);
    if (!rates?.size || !credits || !comparable([plan, ...packs])) return null;
    const allowance = credits * (plan.interval === 'year' ? 12 : 1);
    return wholePercent(1 - plan.price! / allowance / Math.min(...rates.values()));
}
export function yearlySaving(plan: DisplayPackage, plans: readonly DisplayPackage[]): number | null {
    const monthly = plans.find(p => p.generationPlan === plan.generationPlan && p.interval === 'month');
    if (plan.interval !== 'year' || !monthly || !comparable([plan, monthly])) return null;
    return wholePercent(1 - plan.price! / (monthly.price! * 12));
}
/** The store cuts a yearly plan's price per month ($15.249 becomes $15.24). This rounds it to the nearest cent, as the
 *  website does, inside the store's own text, so its currency sign and separators stay. A text that does not match the
 *  yearly price stays untouched. */
export function storePricePerMonth(plan: DisplayPackage): string | null {
    const text = plan.pricePerMonthString, year = plan.price;
    if (!text) return null;
    const number = text.match(/\d(?:[\d.,' \u00a0\u202f\u2019]*\d)?/)?.[0];
    if (!number || !year || !Number.isFinite(year)) return text;
    const digits = number.replace(/\D/g, '');
    const unit = 10 ** (/[.,](\d{1,2})$/.exec(number)?.[1].length ?? 0);
    const rounded = Math.round(Math.round(year * unit) / 12);
    if (Math.abs(rounded - Number(digits)) > 1) return text;
    let left = String(rounded).padStart(digits.length, '0');
    const filled = [...number].reverse().map(mark => {
        if (!/\d/.test(mark)) return mark;
        const digit = left.slice(-1);
        left = left.slice(0, -1);
        return digit;
    }).reverse().join('');
    return text.replace(number, () => left + filled);
}
export function typicalCosts(models: readonly CatalogModel[]) {
    const median = (kind: 'image' | 'video') => {
        const values = models.filter(m => kindOf(m.modality) === kind && !m.gated && !m.capabilities?.inputs?.plan_id && Number.isFinite(m.credits) && m.credits > 0).map(m => m.credits).sort((a, b) => a - b);
        const middle = Math.floor(values.length / 2);
        return values.length ? values[middle] : null;
    };
    return { video: median('video'), image: median('image') };
}
export const planName = (value: string) => t(['lite', 'starter', 'plus', 'ultra'].includes(value) ? `credits.plan.${value}` : 'credits.plan.unknown');

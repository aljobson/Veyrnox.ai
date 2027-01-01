import { formatNumber, isRtlLocale, t } from './i18n';
import { isRecommendedTier, type DisplayPackage, type Interval } from './billing';
import { estimateCredits, kindOf, type CatalogModel } from './media';
import { outputDurationLabel } from './modelFacts';
import { CADENCE_COPY } from './planCadence';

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
/** A yearly plan is charged once and credited every month; the others are credited once per charge. */
const grantsPerCharge = (interval: Interval | null) => interval === 'year' ? 12 : 1;

const CHARGES_PER_YEAR: Record<Interval, number> = { week: 52, month: 12, year: 1 };
export interface CadenceSaving { readonly pct: number; readonly against: 'week' | 'month' }
/** How much less a year costs on this plan than on the same tier paid weekly, or monthly when no weekly plan is offered. */
export function cadenceSaving(plan: DisplayPackage, plans: readonly DisplayPackage[]): CadenceSaving | null {
    if (plan.interval !== 'month' && plan.interval !== 'year') return null;
    const same = (interval: Interval) => plans.find(p => p.generationPlan === plan.generationPlan && p.interval === interval);
    const weekly = same('week');
    const base = weekly ?? (plan.interval === 'year' ? same('month') : undefined);
    if (!base || !comparable([plan, base])) return null;
    const against = weekly ? 'week' : 'month';
    const pct = wholePercent(1 - plan.price! * CHARGES_PER_YEAR[plan.interval] / (base.price! * CHARGES_PER_YEAR[against]));
    return pct >= 1 ? { pct, against } : null;
}
export const cadenceSavingLine = (saving: CadenceSaving | null): string | null => saving
    ? t(saving.against === 'week' ? 'creditsPage.saveVsWeekly' : 'creditsPage.yearlySave', { pct: saving.pct }) : null;
/** "Yearly −49%, Recommended": the saving of the chosen tier on the period switch, else of the recommended or first tier, and the mark that stays on yearly whichever period is open. The tabs show each on its own line (`separator` "\n"); a screen reader gets one phrase. */
export function cadenceLabel(interval: Interval, chosenId: string | null | undefined, plans: readonly DisplayPackage[], separator: ' ' | '\n' = ' '): string {
    const tier = (plans.find(p => p.id === chosenId) ?? plans.find(isRecommendedTier) ?? plans[0])?.generationPlan;
    const label = t(CADENCE_COPY[interval].label);
    const mark = interval === 'year' ? `${separator === '\n' ? '\n' : ', '}${t('paywallOffer.recommended')}` : '';
    const plan = plans.find(p => p.interval === interval && p.generationPlan === tier);
    const saving = plan ? cadenceSaving(plan, plans) : null;
    if (!saving) return `${label}${mark}`;
    const minus = `\u2212${formatNumber(saving.pct)}%`;
    return `${label}${separator}${isRtlLocale() ? `\u2066${minus}\u2069` : minus}${mark}`;
}
export function subscriptionSavingPercent(plan: DisplayPackage, credits: number | undefined, packs: readonly DisplayPackage[]): number | null {
    const rates = packRates(packs);
    if (!rates?.size || !credits || !comparable([plan, ...packs])) return null;
    const allowance = credits * grantsPerCharge(plan.interval);
    return wholePercent(1 - plan.price! / allowance / Math.min(...rates.values()));
}
/** What a longer period is worth, for a plan list: the yearly price per month, then the saving. */
export function cadenceValueLines(plan: DisplayPackage, plans: readonly DisplayPackage[]): string[] {
    const perMonth = plan.interval === 'year' ? storePricePerMonth(plan) : null;
    return [perMonth && t('creditsPage.yearlyMonthly', { amount: perMonth }), cadenceSavingLine(cadenceSaving(plan, plans))]
        .filter((line): line is string => !!line);
}
/** The store cuts a yearly plan's price per month ($15.249 becomes $15.24). This rounds it to the nearest cent, as the
 *  website does, inside the store's own text, so its currency sign and separators stay. A text that does not match the
 *  yearly price stays untouched. */
const DECIMAL_ZEROES = [0x30, 0x660, 0x6f0, 0x966, 0xff10] as const;
const decimalDigit = (mark: string): { value: number; zero: number } | null => {
    const point = mark.codePointAt(0);
    const zero = point === undefined ? undefined : DECIMAL_ZEROES.find(candidate => point >= candidate && point <= candidate + 9);
    return zero === undefined || point === undefined ? null : { value: point - zero, zero };
};
export function storePricePerMonth(plan: DisplayPackage): string | null {
    const text = plan.pricePerMonthString, year = plan.price;
    if (!text) return null;
    const textMarks = [...text];
    const start = textMarks.findIndex(mark => decimalDigit(mark) !== null);
    if (start < 0 || !year || !Number.isFinite(year)) return text;
    const allowed = ".,' \u00a0\u202f\u2019\u066b\u066c";
    let end = start;
    while (end < textMarks.length && (decimalDigit(textMarks[end]) !== null || allowed.includes(textMarks[end]))) end += 1;
    while (end > start && decimalDigit(textMarks[end - 1]) === null) end -= 1;
    const numberMarks = textMarks.slice(start, end);
    const digitMarks = numberMarks.map(decimalDigit).filter((mark): mark is { value: number; zero: number } => mark !== null);
    if (!digitMarks.length) return text;
    let decimalAt = -1, fractionDigits = 0;
    for (let i = numberMarks.length - 1; i >= 0; i -= 1) {
        if (!'.,\u066b'.includes(numberMarks[i])) continue;
        const tail = numberMarks.slice(i + 1);
        if (tail.length >= 1 && tail.length <= 2 && tail.every(mark => decimalDigit(mark) !== null)) {
            decimalAt = i; fractionDigits = tail.length;
        }
        break;
    }
    const digits = digitMarks.map(mark => mark.value).join('');
    const unit = 10 ** fractionDigits;
    const rounded = Math.round(Math.round(year * unit) / 12);
    if (Math.abs(rounded - Number(digits)) > 1) return text;
    let left = String(rounded).padStart(digits.length, '0');
    const zero = digitMarks[0].zero;
    const localize = (value: string) => [...value].map(mark => String.fromCodePoint(zero + Number(mark))).join('');
    const filled = [...numberMarks].reverse().map(mark => {
        if (decimalDigit(mark) === null) return mark;
        const digit = left.slice(-1);
        left = left.slice(0, -1);
        return localize(digit);
    }).reverse().join('');
    let replacement = localize(left) + filled;
    const originalInteger = numberMarks.slice(0, decimalAt < 0 ? numberMarks.length : decimalAt);
    const replacementMarks = [...replacement];
    const integerEnd = replacementMarks.length - fractionDigits - (decimalAt < 0 ? 0 : 1);
    const integer = replacementMarks.slice(0, integerEnd);
    if (left && integer.length > 3 && originalInteger.every(mark => decimalDigit(mark) !== null)) {
        const separator = zero === 0x660 || zero === 0x6f0 ? '\u066c' : numberMarks[decimalAt] === ',' ? '.' : ',';
        const first = integer.length % 3 || 3;
        replacement = [integer.slice(0, first).join(''), ...Array.from({ length: Math.ceil((integer.length - first) / 3) }, (_, i) => integer.slice(first + i * 3, first + i * 3 + 3).join(''))].join(separator)
            + replacementMarks.slice(integerEnd).join('');
    }
    const number = numberMarks.join('');
    return text.replace(number, () => replacement);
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

const FINISHED_VIDEO_SECONDS = 30;

// The cheapest clip a person can really buy, with the model, length and charge it comes from.
function clipExample(models: readonly CatalogModel[]) {
    const clips = models.flatMap(m => {
        const length = m.durations[0] ?? null;
        const seconds = Number.parseInt(outputDurationLabel(m, length ?? undefined) ?? '', 10);
        return seconds > 0 ? [{ model: m.name.replace(/\s*\(\d+\s?s\)$/i, ''), seconds, credits: estimateCredits(m, length) }] : [];
    });
    return clips.reduce<(typeof clips)[number] | null>((best, clip) => !best || clip.credits < best.credits ? clip : best, null);
}

// Informational examples only. Never substitute the median pack examples or a cached quote.
export function creationExamples(models: readonly CatalogModel[]) {
    const eligible = models.filter(m => !m.gated && Number.isSafeInteger(m.credits) && m.credits > 0 &&
        !Object.values(m.capabilities?.media ?? {}).some(slot => slot.required));
    const lowest = (items: CatalogModel[]) => Math.min(...items.map(m => m.credits));
    const image = lowest(eligible.filter(m => m.modality === 'text-to-image'));
    const video = clipExample(eligible.filter(m => m.modality === 'text-to-video' &&
        !['plan', 'plan_id', 'topic', 'clips'].some(key => key in (m.capabilities?.inputs ?? {}))));
    const song = lowest(eligible.filter(m => m.modality === 'text-to-audio' && !!m.capabilities?.inputs?.lyrics));
    if (!video || ![image, song].every(Number.isFinite)) return null;
    const clips = Math.ceil(FINISHED_VIDEO_SECONDS / video.seconds);
    return { image, video, song, finished: { seconds: FINISHED_VIDEO_SECONDS, clips, credits: clips * video.credits } };
}

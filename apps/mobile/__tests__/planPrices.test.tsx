import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PackCard } from '../src/components/credits/PackCard';
import { PlanCards } from '../src/components/credits/PlanCards';
import { toDisplayPackages } from '../src/lib/billing';
import { cadenceSaving, storePricePerMonth } from '../src/lib/creditOffers';
import { ACTIVE_LOCALES, CATALOGS, setLocaleFromDevice } from '../src/lib/i18n';
import { rawText } from '../src/lib/i18n/translate';
// The website's test reads the same file, so the two cannot show different numbers unnoticed.
import PRICES from '../../../tests/fixtures/planPrices.json';

jest.mock('../src/components/VeyCardPeek', () => ({ VeyCardPeek: () => null, peekRoom: () => 0 }));
void [RN.View, RN.Text, RN.Pressable];
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
// The store cuts the monthly amount instead of rounding it: 15.249 arrives as $15.24.
const product = (identifier: string, cents: number, pricePerMonthString: string | null = null) => ({ identifier, product: { identifier, title: identifier, price: cents / 100, priceString: usd(cents), currencyCode: 'USD', pricePerMonthString } });
const plans = toDisplayPackages(PRICES.plans.flatMap(p => [product(`ai.veyrnox.generation.${p.family}.monthly`, p.monthlyCents),
    product(`ai.veyrnox.generation.${p.family}.annual`, p.yearlyCents, usd(Math.floor(p.yearlyCents / 12)))]));
const packId = (credits: number) => `ai.veyrnox.credits.${credits}`;
const packs = toDisplayPackages(PRICES.packs.map(p => product(packId(p.credits), p.cents)), PRICES.packs.map(p => ({ store_product_id: packId(p.credits), credits: p.credits })));
const credits = new Map(PRICES.plans.flatMap(p => [[`${p.family}-monthly`, p.credits], [`${p.family}-yearly`, p.credits]] as const));

let root: Root;
const textOf = (node: TestInstance): string => rawText(node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('|'));
// The price and its period are two texts, on one line or two by text size, so the card is read without the mark between them.
const cardText = () => textOf(root.container).replaceAll(/\| ?\/ /g, ' / ');
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); setLocaleFromDevice(['en']); });

test.each(PRICES.plans)('$family shows the same credits, yearly price per month and savings as the website', async plan => {
    const own = plans.filter(p => p.generationPlan === plan.family);
    await act(async () => root.render(<PlanCards readOnly plans={own} packs={packs} credits={credits} cadence="year" />));
    const yearly = cardText();
    expect(yearly).toContain(`${plan.creditsText} creation credits each month`);
    expect(yearly).toContain(`${usd(plan.yearlyCents)} / year`);
    expect(yearly).toContain(`$${plan.perMonth} a month, billed yearly`);
    expect(yearly).toContain(`Save ${plan.savingOnMonthly}% compared with paying monthly`);
    expect(yearly).toContain(`${plan.savingOnBestPack}%`);
    await act(async () => root.render(<PlanCards readOnly plans={own} packs={packs} credits={credits} cadence="month" />));
    const monthly = cardText();
    expect(monthly).toContain(`${plan.creditsText} creation credits each month`);
    expect(monthly).toContain(`${usd(plan.monthlyCents)} / month`);
    // Only the period switch may name the yearly saving; the monthly card itself claims none.
    expect(monthly.replaceAll(`Yearly|\u2212${plan.savingOnMonthly}%`, '')).not.toContain('%');
    expect(root.container.queryAll(n => n.props.accessibilityLabel === `Yearly \u2212${plan.savingOnMonthly}%, Recommended`).length).toBeGreaterThan(0);
});

test.each([{ disabled: false }, { disabled: true }])('a long period name keeps its own line and never hides the saving (disabled: $disabled)', async ({ disabled }) => {
    setLocaleFromDevice(['ru']);
    const own = plans.filter(p => p.generationPlan === 'starter');
    await act(async () => root.render(<PlanCards readOnly disabled={disabled} plans={own} packs={packs} credits={credits} cadence="year" />));
    const tab = root.container.queryAll(n => n.props.accessibilityRole === 'tab' && /\u2212\d+%, /.test(String(n.props.accessibilityLabel)))[0];
    const lines = tab.queryAll(n => n.type === 'Text');
    expect(lines).toHaveLength(3);
    const [period, saving, mark] = lines.map(textOf);
    expect(`${period} ${saving}, ${mark}`).toBe(tab.props.accessibilityLabel);
    for (const line of lines) expect(line.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
});

test('weekly cards show the week\'s price, credits and expiry, and monthly and yearly name their saving against weekly', async () => {
    const weekly = toDisplayPackages([product('ai.veyrnox.generation.starter.weekly', 699)]);
    const own = [...weekly, ...plans.filter(p => p.generationPlan === 'starter')];
    const grants = new Map([...credits, ['starter-weekly', 460] as const]);
    const show = async (cadence: 'week' | 'month' | 'year') => {
        await act(async () => root.render(<PlanCards readOnly plans={own} packs={packs} credits={grants} cadence={cadence} />));
        return cardText();
    };
    const week = await show('week');
    expect(week).toContain('$6.99 / week');
    expect(week).toContain('460 creation credits each week');
    expect(week).toContain('expire at the end of that week');
    expect(week).not.toContain('compared with paying');
    expect(await show('month')).toContain('Save 37% compared with paying weekly');
    expect(await show('year')).toContain('Save 49% compared with paying weekly');
});

test.each(PRICES.packs)('the $creditsText pack writes its credits with a comma and keeps the store price', async pack => {
    const item = packs.find(p => p.credits === pack.credits)!;
    await act(async () => root.render(<PackCard pack={item} readOnly />));
    expect(textOf(root.container)).toContain(`${pack.creditsText} credits`);
    expect(textOf(root.container)).toContain(usd(pack.cents));
});

test('a saving is rounded down, and an exact percentage stays exact', () => {
    const [month, year] = plans.filter(p => p.generationPlan === 'lite');
    expect(cadenceSaving({ ...year, price: 96 }, [month])?.pct).toBe(20);
    expect(cadenceSaving({ ...year, price: 96.01 }, [month])?.pct).toBe(19);
});

test.each([
    ['$47.41', 569, '$47.42'],
    ['47,41 €', 569, '47,42 €'],
    ['US$ 1,249.99', 14999.94, 'US$ 1,250.00'],
    ['1.249,99 €', 14999.94, '1.250,00 €'],
    ['$9.99', 119.94, '$10.00'],
    ['¥1,216', 14600, '¥1,217'],
    ['¥999', 11999, '¥1,000'],
    ['٤٧٫٤١ US$', 569, '٤٧٫٤٢ US$'],
    ['٩٩٩', 11999, '١٬٠٠٠'],
    ['$8.08', 96.99, '$8.08'],
])('the store text %s for %d a year becomes %s', (text, price, expected) => {
    expect(storePricePerMonth({ ...plans[0], price, pricePerMonthString: text })).toBe(expected);
});

test.each([['$3.99', 569], ['', 569], ['$47.41', null], ['$47.41', NaN]])('a store text that cannot be matched to the yearly price is left as it is: %s, %s', (text, price) => {
    expect(storePricePerMonth({ ...plans[0], price, pricePerMonthString: text })).toBe(text || null);
});

test('the names above the plans fit both Monthly and Yearly, in every language', () => {
    const month = /month|شهر|monat|mensu|मासिक|月|월|mensa|месяч/i;
    for (const code of ACTIVE_LOCALES) for (const key of ['credits.subscriptions.title', 'creditsPage.subscriptions', 'credits.paywall.planTab']) {
        const text = CATALOGS[code]![key];
        expect([code, key, text && !month.test(text)]).toEqual([code, key, true]);
    }
});

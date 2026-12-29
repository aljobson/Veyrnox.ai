#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Kept for entitlement settlement; never part of the saleable catalog.
export const RETIRED_GENERATION_PRODUCTS = new Set(['monthly', 'annual'].flatMap(interval => [
    `ai.veyrnox.generation.ultra.${interval}`, `ai.veyrnox.generation.ultra.${interval}:${interval}`,
]));

const CATALOG_SIZE = 30;
const schema = new URL('../packages/db/schema/supabase/', import.meta.url);
const sql = name => readFileSync(new URL(name + '.sql', schema), 'utf8').replace(/--[^\n]*/g, '');
function section(source, pattern, label) {
    const match = source.match(pattern);
    if (!match) throw new Error(`Catalog SQL shape changed: ${label}`);
    return match[1];
}
function rows(source) {
    return [...source.matchAll(/\(([^()]*)\)/g)].map(match => match[1].split(',').map(value => {
        const token = value.trim();
        if (/^'[^']*'$/.test(token)) return token.slice(1, -1);
        if (/^\d+$/.test(token)) return Number(token);
        if (token === 'true' || token === 'false') return token === 'true';
        throw new Error('Unsupported catalog SQL value');
    }));
}
function insertedPlans(name, table) {
    const source = sql(name);
    const match = source.match(new RegExp(`INSERT INTO public\\.${table}\\s*\\(([^)]+)\\)\\s*VALUES\\s*([\\s\\S]*?)ON CONFLICT`));
    if (!match) throw new Error(`Catalog plan INSERT changed: ${name}`);
    const columns = match[1].split(',').map(x => x.trim());
    return rows(match[2]).map(values => {
        if (values.length !== columns.length) throw new Error(`Catalog plan columns changed: ${name}`);
        return { active: true, ...Object.fromEntries(columns.map((key, i) => [key, values[i]])) };
    });
}

// A deliberately bounded SQL reader for the catalog at migration 0541 (ADR-0343), not a SQL interpreter.
// Values come from INSERTs and the subsequent guarded UPDATEs, never duplicated price constants.
export function storeBillingCatalog() {
    const generation = new Map();
    for (const name of ['0186_credit_subscriptions', '0381_lite_plan_and_plan_credit_limits', '0383_yearly_credit_subscriptions']) {
        for (const plan of insertedPlans(name, 'credit_subscription_plans')) generation.set(plan.id, plan);
        for (const match of sql(name).matchAll(/UPDATE public\.credit_subscription_plans SET credits = (\d+), updated_at = now\(\)\s*WHERE id = '([^']+)'/g)) {
            const plan = generation.get(match[2]);
            if (!plan) throw new Error('Catalog credit UPDATE names an unknown plan');
            plan.credits = Number(match[1]);
        }
    }
    const activation = sql('0385_activate_yearly_plans');
    if (!/SET active = true/.test(activation)) throw new Error('Yearly activation SQL changed');
    for (const [id, price, credits] of rows(section(activation, /FROM \(VALUES([\s\S]*?)\) AS v\(id, price, credits\)/, 'yearly activation'))) {
        const plan = generation.get(id);
        if (!plan || plan.price_usd_cents !== price || plan.credits !== credits) throw new Error('Yearly activation no longer matches');
        plan.active = true;
    }
    // Historical yearly price-point adjustments.
    const pricePoints = sql('0407_store_yearly_price_points');
    for (const match of pricePoints.matchAll(/UPDATE public\.credit_subscription_plans SET price_usd_cents = (\d+), updated_at = now\(\)\s*WHERE id = '([^']+)' AND billing_interval = 'year' AND credits = (\d+)/g)) {
        const plan = generation.get(match[2]);
        if (!plan || plan.credits !== Number(match[3])) throw new Error('Catalog price UPDATE no longer matches');
        plan.price_usd_cents = Number(match[1]);
    }
    // 0539 (ADR-0343): one price list on every channel. Monthly plans keep their price and take the new
    // credits; yearly plans take the new price and credits. Each row must name a plan read above.
    const uniform = sql('0539_uniform_yearly_discount_plan_credits');
    for (const [id, price, credits] of rows(section(uniform, /FROM \(VALUES([\s\S]*?)\) AS v\(id, price, credits, old_credits\)/, '0539 monthly'))) {
        const plan = generation.get(id);
        if (!plan || plan.price_usd_cents !== price) throw new Error('0539 monthly plan no longer matches the catalog');
        plan.credits = credits;
    }
    for (const [id, price, , credits] of rows(section(uniform, /FROM \(VALUES((?:(?!FROM \(VALUES)[\s\S])*?)\) AS v\(id, price, old_price, credits, old_credits\)/, '0539 yearly'))) {
        const plan = generation.get(id);
        if (!plan) throw new Error('0539 yearly plan is unknown');
        plan.price_usd_cents = price;
        plan.credits = credits;
    }
    const reprice = sql('0641_credit_unit_reprice');
    for (const [id, price, , credits] of rows(section(reprice, /INSERT INTO reprice_0637_plans VALUES([\s\S]*?);/, '0637 plans'))) {
        const plan = generation.get(id);
        if (!plan || plan.price_usd_cents !== price) throw new Error('0637 plan no longer matches the catalog');
        plan.credits = credits;
    }
    // 0776 (ADR-0108 amendment 13): weekly plans. Their Google Play products are mapped in 0783.
    const weekly = sql('0776_weekly_store_plans');
    for (const [id, price, credits] of rows(section(weekly, /FROM \(VALUES([\s\S]*?)\) AS v\(id, price, credits\)/, '0776 weekly plans'))) {
        generation.set(id, { id, billing_interval: 'week', price_usd_cents: price, credits, active: true });
    }
    const removedIos = new Set([...pricePoints.matchAll(/DELETE FROM public\.credit_subscription_store_products\s*WHERE channel = 'ios' AND store_product_id = '([^']+)'/g)].map(m => m[1]));
    if (removedIos.size !== 1) throw new Error('Catalog iOS removal SQL changed');
    const publish = new Map(['0293_social_publish_plans', '0340_weekly_social_publish_plan', '0341_annual_social_publish_plan']
        .flatMap(name => insertedPlans(name, 'social_publish_plans')).map(plan => [plan.id, plan]));
    // 0555: Publish annual moves from $126.00 to $125.99 to match the App Store price point.
    const annualPrice = sql('0555_publish_annual_price_12599').match(/UPDATE public\.social_publish_plans\s+SET price_usd_cents = (\d+),[^;]*?WHERE id = 'publish-annual'/);
    if (!annualPrice || !publish.has('publish-annual')) throw new Error('Catalog Publish annual price UPDATE changed');
    publish.get('publish-annual').price_usd_cents = Number(annualPrice[1]);
    // 0541 (ADR-0343): the store packs carry the web credit sizes (156 / 392 / 1,177). 0421's 209 / 523 / 1571 and 0394's 100/300/1000 are retired.
    const parity = sql('0394_mobile_credit_pack_parity');
    const packs = rows(section(sql('0541_store_packs_follow_new_plan_rate'), /INSERT INTO public\.credit_packs \(id, sales_channel, credits, price_usd_cents, store_product_id, active\)\s*VALUES([\s\S]*?)ON CONFLICT/, 'packs'));
    const repricedPacks = new Map(rows(section(reprice, /FROM \(VALUES((?:(?!FROM \(VALUES)[\s\S])*?)\) v\(suffix,old_credits,new_credits,price\)/, '0637 store packs'))
        .map(([suffix, oldCredits, credits, price]) => [String(suffix), { oldCredits, credits, price }]));
    for (const pack of packs) {
        const current = repricedPacks.get(pack[4].split('.').at(-1));
        if (!current || pack[2] !== current.oldCredits || pack[3] !== current.price) throw new Error('0637 store pack drift');
        pack[2] = current.credits;
    }
    const catalog = packs.map(([, store, credits, price, productId]) => ({ store, productId,
        kind: 'consumable', credits, plan: null, period: null, priceUsdCents: price,
        offering: 'credits', entitlement: null, package: productId.split('.').at(-1) }));
    const addPlan = (store, productId, planId, entitlement) => {
        const plan = (entitlement === 'generation' ? generation : publish).get(planId);
        if (!plan) throw new Error(`Unknown mapped plan: ${planId}`);
        if (!plan.active || RETIRED_GENERATION_PRODUCTS.has(productId)) return;
        const suffix = productId.split(':')[0].split('.').slice(entitlement === 'generation' ? -2 : -1).join('-');
        // Released apps refuse a weekly package in `generation`, so weekly has its own offering (amendment 14).
        const offering = entitlement === 'generation' && plan.billing_interval === 'week' ? 'generation_weekly' : entitlement;
        catalog.push({ store, productId, kind: 'auto-renewable subscription', credits: plan.credits ?? null,
            plan: plan.id, period: plan.billing_interval, priceUsdCents: plan.price_usd_cents,
            offering, entitlement, package: suffix });
    };
    for (const [product, plan] of rows(section(sql('0346_store_publish_subscriptions'), /FROM \(VALUES([\s\S]*?)\) AS m\(product, plan\)/, 'Publish mapping'))) {
        addPlan('ios', product, plan, 'publish');
    }
    const mapping = sql('0393_store_generation_subscriptions');
    for (const [family, storeInterval, planInterval] of rows(section(mapping, /FROM \(VALUES([\s\S]*?)\)\s*AS plans\(family, store_interval, plan_interval\)/, 'Generation mapping'))) {
        const productId = `ai.veyrnox.generation.${family}.${storeInterval}`;
        if (!removedIos.has(productId)) addPlan('ios', productId, `${family}-${planInterval}`, 'generation');
    }
    for (const source of [weekly, sql('0783_weekly_play_store_plans')]) {
        for (const [store, product, plan] of rows(section(source, /INSERT INTO public\.credit_subscription_store_products \(channel, store_product_id, plan_id\)\s*VALUES([\s\S]*?)ON CONFLICT/, 'weekly mapping'))) {
            addPlan(store, product, plan, 'generation');
        }
    }
    // 0394's qualified Play identifiers are the saleable products. Unqualified historical
    // mappings remain valid for settlement, but are not additional products to create.
    for (const match of parity.matchAll(/FROM \(VALUES([^;]*?)\) AS mapping\(product_id, plan_id\)/g)) {
        for (const [product, plan] of rows(match[1])) addPlan('android', product, plan, product.includes('.generation.') ? 'generation' : 'publish');
    }
    if (catalog.length !== CATALOG_SIZE || new Set(catalog.map(p => `${p.store}:${p.productId}`)).size !== CATALOG_SIZE) {
        throw new Error('Catalog mapping shape changed; review the SQL reader');
    }
    return catalog.sort((a, b) => a.store.localeCompare(b.store) || a.productId.localeCompare(b.productId));
}

export function catalogMarkdown(catalog = storeBillingCatalog()) {
    return ['| Store | Product ID | Kind | Credits / plan | Period | USD | Offering / package |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        ...catalog.map(p => `| ${p.store} | ${p.productId} | ${p.kind} | ${p.plan ?? p.credits}${p.plan && p.credits ? ` (${p.credits} credits/${p.period === 'week' ? 'week' : 'month'})` : ''} | ${p.period ?? 'one-off'} | $${(p.priceUsdCents / 100).toFixed(2)} | ${p.offering} / ${p.package} |`)].join('\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    console.log(process.argv.includes('--json') ? JSON.stringify(storeBillingCatalog(), null, 2) : catalogMarkdown());
}

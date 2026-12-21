import { afterWelcomeHref, hardPaywallEnabled, hardPaywallState, isHardPaywallExempt } from '../src/lib/hardPaywall';
import { requestOffer } from '../src/lib/paywallPrompt';
jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: () => null }));
declare const __dirname: string;
const { readFileSync } = require('fs') as { readFileSync(path: string, encoding: 'utf8'): string };
const { join } = require('path') as { join(...parts: string[]): string };

const source = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');
const repoSource = (path: string) => readFileSync(join(__dirname, '..', '..', '..', path), 'utf8');

describe('paywall UI wiring', () => {
    test('ships the production welcome flag with a dismissible prompt', () => {
        const layout = source('src/app/(app)/_layout.tsx');
        const eas = JSON.parse(source('eas.json'));
        const prompt = source('src/components/PaywallPrompt.tsx');
        expect(layout).toContain('<PaywallPrompt />');
        expect(layout).toContain('<HardPaywallGate>');
        expect(eas.build.production.env.EXPO_PUBLIC_HARD_PAYWALL_ENABLED).toBe('true');
        expect(prompt).toContain('listenForOffer(');
        expect(source('src/components/paywall/PaywallSheet.tsx')).toContain('onRequestClose={close}');
        expect(prompt).toContain("if (operation.phase === 'store') return false");
        expect(source('src/components/paywall/PaywallSheet.tsx')).toContain('variant="tertiary" label={t(\'credits.paywall.allOptions\')}');
        expect(prompt).toContain("router.push('/credits')");
        expect(source('src/components/paywall/PaywallSheet.tsx')).toContain('subscriptionsOpen && !billing.generationActive');
    });

    test('production first run routes through Vibe and leaves sign-up credits spendable on exit', () => {
        const env = JSON.parse(source('eas.json')).build.production.env;
        const enabled = hardPaywallEnabled(env.EXPO_PUBLIC_HARD_PAYWALL_ENABLED);
        const route = afterWelcomeHref(enabled, env.EXPO_PUBLIC_CREATOR_PROFILE_ENABLED === 'true');
        expect(route).toBe('/vibe?from=welcome');
        expect(isHardPaywallExempt(route.split('?')[0])).toBe(true);
        expect(isHardPaywallExempt('/')).toBe(false);
        const account = { enabled, paidAccess: false, accessResolved: true, billingStatus: 'ready' as const };
        expect(hardPaywallState({ ...account, balance: 10 })).toBe('open');
        expect(hardPaywallState({ ...account, balance: 0 })).toBe('locked');
    });

    test('QA-008: a failed offerings load can be retried from the provider', () => {
        const provider = source('src/billing/BillingProvider.tsx');
        expect(provider).toContain('retryOfferings');
        expect(provider).toContain('[beginSessionTask, offeringsLoad, reconcile]');
    });

    test('credits screen includes subscriptions, current packs, restore and policy links', () => {
        const credits = source('src/app/(app)/credits.tsx');
        expect(credits).toContain('offerings?.all.generation');
        expect(credits).toContain('offerings?.all.credits');
        expect(credits).toContain('webParityPacks(toDisplayPackages(paidPackPackages, packCatalog))');
        expect(credits).toContain('renewalTerms(');
        expect(credits).toContain("runPurchase({ kind: 'restore' })");
        expect(source('src/billing/storePurchaseStore.ts')).toContain('deps.billing.restore(core.lease)');
        expect(credits).toContain('!billing.generationPurchaseReady');
        expect(credits).toContain('billing.refreshGenerationAccess()');
        expect(source('src/billing/storePurchaseStore.ts')).toContain('minimumIncrease: pack.expectedCredits, deadlineMs: Date.now() + 40_000');
        expect(credits).toContain('[billing.generationSource, billing.publishSource]');
        expect(credits).toContain('purchase.actions.manage');
        expect(credits).toContain('LEGAL_LINKS.slice(0, 2)');
    });

    test('generation checkout rechecks web entitlement and Restore requires account binding', () => {
        const provider = source('src/billing/BillingProvider.tsx');
        expect(provider).toContain('generationPurchaseReady = canPurchase && serverGenerationResolved && !generationEntitled');
        expect(provider).toContain("accepted.kind === 'generation' && (generationActive || await refreshGenerationAccess(task))");
        expect(provider).toContain("if (!owner || !canRestore || bound.current?.gen !== task.gen) throw new Error('billing_not_ready')");
    });

    test('store catalog and owner checklist use the deployed web pack sizes', () => {
        const packMigration = repoSource('packages/db/schema/supabase/0541_store_packs_follow_new_plan_rate.sql');
        const migration = repoSource('packages/db/schema/supabase/0394_mobile_credit_pack_parity.sql');
        const checklist = repoSource('docs/mobile/M7-STORE-SUBMISSION-CHECKLIST.md');
        for (const size of [156, 392, 1177]) {
            expect(packMigration).toContain(`ai.veyrnox.credits.${size}`);
            expect(checklist).toContain(size === 156 ? '`ai.veyrnox.credits.156`' : `\`.${size}\``);
        }
        expect(checklist).not.toContain('`ai.veyrnox.credits.100`, `.270`, `.1200`, `.3000`');
        expect(migration).toContain('ai.veyrnox.generation.lite.monthly:monthly');
        expect(migration).toContain('ai.veyrnox.publish.annual:annual');
        expect(checklist).toContain('productId:basePlanId');
        expect(checklist).toContain('EXPO_PUBLIC_REVENUECAT_ANDROID_KEY');
    });
});

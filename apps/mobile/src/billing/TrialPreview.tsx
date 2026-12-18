import { createContext, useContext, type ReactNode } from 'react';
import type { ApiClient } from '../lib/api';
import type { RcPackage } from '../lib/billing';
import { usePlanCatalog } from '../lib/usePlanCatalog';
import { resolvePaidPlans, subscriptionDays } from './paidOffer';

// Signed-out onboarding can describe an available offer, never start a purchase.
export const TrialPreview = createContext<{ api: Pick<ApiClient, 'request'>; packages: readonly RcPackage[] } | null>(null);

export function TrialPreviewBody({ trial, fallback }: { trial: ReactNode; fallback: ReactNode }) {
    const source = useContext(TrialPreview);
    if (!source || !source.packages.some(pkg => subscriptionDays(pkg.product) === 3)) return fallback;
    return <CatalogPreview {...source} trial={trial} fallback={fallback} />;
}

function CatalogPreview({ api, packages, trial, fallback }: {
    api: Pick<ApiClient, 'request'>; packages: readonly RcPackage[]; trial: ReactNode; fallback: ReactNode;
}) {
    const { catalog } = usePlanCatalog(api);
    return resolvePaidPlans(packages, catalog).plans.some(plan => plan.trialDays === 3) ? trial : fallback;
}

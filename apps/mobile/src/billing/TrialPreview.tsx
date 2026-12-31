import { createContext, useContext, type ReactNode } from 'react';
import { API_BASE, ApiError, type ApiClient } from '../lib/api';
import type { RcPackage } from '../lib/billing';
import { usePlanCatalog } from '../lib/usePlanCatalog';
import { resolvePaidPlans, subscriptionDays } from './paidOffer';

// Signed-out onboarding can describe an available offer, never start a purchase.
export const TrialPreview = createContext<{ packages: readonly RcPackage[] } | null>(null);

// The app's own client sends nothing without a session, and nobody here has one yet. The plan list is public.
const publicPlans: Pick<ApiClient, 'request'> = {
    async request<T>(path: string): Promise<T> {
        const response = await fetch(`${API_BASE}${path}`);
        if (!response.ok) throw new ApiError(response.status, 'unknown');
        return await response.json() as T;
    },
};

export function TrialPreviewBody({ trial, fallback }: { trial: ReactNode; fallback: ReactNode }) {
    const source = useContext(TrialPreview);
    if (!source || !source.packages.some(pkg => subscriptionDays(pkg.product) === 3)) return fallback;
    return <CatalogPreview {...source} trial={trial} fallback={fallback} />;
}

function CatalogPreview({ packages, trial, fallback }: {
    packages: readonly RcPackage[]; trial: ReactNode; fallback: ReactNode;
}) {
    const { catalog } = usePlanCatalog(publicPlans);
    return resolvePaidPlans(packages, catalog).plans.some(plan => plan.trialDays === 3) ? trial : fallback;
}

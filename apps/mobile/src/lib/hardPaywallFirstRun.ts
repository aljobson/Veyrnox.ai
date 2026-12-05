// First-run paywall note (ADR-0380, paid-only creation). After sign-up the person is held at the paywall while their
// typed words wait in the signup draft. This says so, and quotes what a first generation costs from the live catalog.
// The price is never computed here and never guessed: no catalog answer means no price is quoted.
import type { CatalogModel } from './media';

export type FirstRunPaywallNote =
    | { readonly kind: 'none' }
    | { readonly kind: 'saved' }
    | { readonly kind: 'savedPrice'; readonly model: string; readonly credits: number };

export function firstRunPaywallNote(input: {
    readonly enabled: boolean;
    readonly keptModelId: string | null | undefined;
    readonly models: ReadonlyArray<Pick<CatalogModel, 'id' | 'name' | 'credits'>> | null | undefined;
}): FirstRunPaywallNote {
    const { enabled, keptModelId, models } = input;
    if (!enabled || !keptModelId) return { kind: 'none' };
    const model = models?.find(item => item.id === keptModelId);
    const credits: unknown = model?.credits;
    if (!model || typeof credits !== 'number' || !Number.isSafeInteger(credits) || credits <= 0) return { kind: 'saved' };
    return { kind: 'savedPrice', model: model.name || model.id, credits };
}

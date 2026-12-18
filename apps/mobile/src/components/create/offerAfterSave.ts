import { requestOffer } from '../../lib/paywallPrompt';
import { hardPaywallEnabled } from '../../lib/hardPaywall';

export async function offerAfterSave(
    kind: 'video' | 'image', balance: number, price: number,
    session: { current(): boolean }, save: () => Promise<boolean>, onFailure: () => void,
) {
    const kept = await save().catch(() => false);
    if (!session.current()) return;
    if (!kept) return onFailure();
    requestOffer(kind, { balance, price, hard: hardPaywallEnabled() });
}

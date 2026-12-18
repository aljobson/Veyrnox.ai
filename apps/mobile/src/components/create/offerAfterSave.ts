import { requestOffer, requestShortfall } from '../../lib/paywallPrompt';

export async function offerAfterSave(
    kind: 'video' | 'image', balance: number, price: number,
    session: { current(): boolean }, save: () => Promise<boolean>, onFailure: () => void,
) {
    const kept = await save().catch(() => false);
    if (!session.current()) return;
    if (!kept) return onFailure();
    requestOffer(kind, { balance, price });
}

export async function refusedAfterSave(
    kind: 'video' | 'image', balance: number, current: () => boolean,
    save: () => Promise<boolean>, onFailure: () => void,
) {
    const kept = await save().catch(() => false);
    if (!current()) return;
    if (!kept) return onFailure();
    requestShortfall(kind, balance);
}

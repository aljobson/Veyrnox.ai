import { aiConsent } from './aiConsentStore';
import { requestShortfall } from './paywallPrompt';
import { guardPaidAction, isPaidAction } from './hardPaywall';

// The one beforeSend every owner-bound API client uses: the hard paywall's paid-action guard, then AI sharing consent.
// `again`: this press may be paid for already, perhaps with the last credits, so the paywall must not keep its answer back.
export const guardedBeforeSend = async (path: string, method: string, again = false): Promise<void> => {
    if (!again) guardPaidAction(path, method);
    await aiConsent.ensure(path, method);
    if (!again) guardPaidAction(path, method);
};

// Generation and editor export own their modal handoff and draft save.
export function onPaymentRequired(path: string, method: string) {
    if (!isPaidAction(path, method)) return;
    const endpoint = path.split('?')[0].replace(/\/$/, '');
    if (endpoint === '/api/v1/generations' || endpoint === '/api/v1/editor/server-render') return;
    const kind = endpoint.includes('/music/videos/') || endpoint.includes('/montage') ? 'video'
        : endpoint.includes('/music/') ? 'song' : 'studio';
    requestShortfall(kind, 0);
}

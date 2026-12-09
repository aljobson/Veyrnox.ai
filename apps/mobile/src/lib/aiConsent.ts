import { t } from './i18n';
import { english } from './i18n/binding';
import { ApiError } from './api';

// ADR-0128 (Apple 5.1.2(i), Google AI-content policy): before the app sends a person's content to a third-party AI
// provider for the first time, it asks, once per wording version and account. Declining sends nothing. The gate sits
// in the API client, so no screen can reach a provider without it. The server's own `consent: true` on uploaded
// sources (ADR-0094, aup-2026-09-26) is separate and unchanged.
// Thrown before a call leaves the phone when the person answered "Not now". Screens map it to one specific message.
export class ConsentDeclinedError extends ApiError {
    constructor() {
        super(400, 'consent_declined');
        this.name = 'ConsentDeclinedError';
    }
}

export const CONSENT_DECLINED_MESSAGE = t('aiConsent.youneedtoaccepttouseAI');

export const AI_CONSENT_VERSION = 'ai-share-2026-10-18';

export const AI_CONSENT_TEXT = {
    title: t('aiConsent.beforeyoucreate'),
    body:
        english('aiConsent.body'),
    privacyLabel: t('aiConsent.readthePrivacyPolicy'),
    agree: t('aiConsent.agreeandcontinue'),
    decline: t('aiConsent.notnow'),
} as const;

// Calls that carry the person's own content toward a provider. Reads, balance and account calls do not.
const CONTENT_POSTS: readonly RegExp[] = [
    /^\/api\/v1\/music\/inspiration\/?(\?|$)/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/?\?phase=confirm(?:&|$)/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/track-adds(?:\?|$)/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/track-add-quotes(?:\?|$)/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/target-stems(\?|$)/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/stems(\?|$)/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/extends(\?|$)/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/covers(\?|$)/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/(sections|replacements)(\?|$)/,
    /^\/api\/v1\/editor\/speech-analyses(?:\/preflight)?\/?(\?|$)/,
    /^\/api\/v1\/editor\/ai-edit\/?(\?|$)/,
    /^\/api\/v1\/generations(\?|$)/,
    /^\/api\/v1\/music\/generations(\?|$)/,
    // A quote sends the look and every shot for the safety check; a submit sends them to the video provider.
    /^\/api\/v1\/music\/videos\/(quote|redo-quote|submit)\/?(\?|$)/,
    /^\/api\/v1\/uploads(\/|\?|$)/,
    /^\/api\/v1\/montage\/plan(\?|$)/,
    /^\/api\/v1\/chat\/threads\/[^/?]+\/messages(\?|$)/,
];

export function sendsContent(path: string, method: string): boolean {
    return method.toUpperCase() === 'POST' && CONTENT_POSTS.some((re) => re.test(path));
}

export interface ConsentStorage {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    remove(key: string): Promise<void>;
}

export interface ConsentGate {
    setUser(userId: string | null): void;
    setPrompter(ask: (() => Promise<boolean>) | null): void;
    canAsk(): boolean;
    // Resolves when the call may go on; throws ApiError(400, 'consent_declined') when the person says Not now.
    // `prompt` asks instead of the app-wide prompter: a screen already presented as a sheet must ask inside it,
    // because iOS shows one sheet at a time and the app-wide one would open hidden underneath.
    ensure(path: string, method: string, prompt?: () => Promise<boolean>): Promise<void>;
    // Whether this account has agreed under the current wording (false while signed out).
    hasAgreed(): Promise<boolean>;
    // Sign-out and account deletion: deletes this account's stored agreement and forgets the account.
    forget(): Promise<void>;
}

export function createConsentGate(storage: ConsentStorage, version = AI_CONSENT_VERSION): ConsentGate {
    let userId: string | null = null;
    let ask: (() => Promise<boolean>) | null = null;
    let pending: Promise<boolean> | null = null;
    let pendingFor: string | null = null;

    const keyFor = (id: string) => `veyrnox.consent.${version}.${id}`;
    // An answer the keychain refused to save holds for this session, so a failed save never asks twice
    // (the second ask would open under a sheet and wait forever).
    const heldThisSession = new Set<string>();
    const agreed = async (id: string) => heldThisSession.has(id) || (await storage.get(keyFor(id)).catch(() => null)) === 'agreed';

    return {
        setUser: (id) => {
            userId = id;
        },
        setPrompter: (fn) => {
            ask = fn;
        },
        canAsk: () => !!userId && !!ask,
        hasAgreed: async () => (userId ? agreed(userId) : false),
        async forget() {
            const id = userId;
            userId = null;
            if (id) heldThisSession.delete(id);
            if (id) await storage.remove(keyFor(id)).catch(() => undefined);
        },
        async ensure(path, method, prompt) {
            if (!sendsContent(path, method)) return;
            const id = userId, asker = prompt ?? ask;
            // No known account or no screen to ask on: refuse rather than send without asking.
            if (!id || !asker) throw new ConsentDeclinedError();
            if (await agreed(id)) return;
            // Different accounts cannot share the same answer.
            while (pending && pendingFor !== id) await pending.catch(() => false);
            if (userId !== id) return;
            pendingFor = id;
            pending ??= asker()
                .then(async (ok) => {
                    // Held in memory only when the save failed; a saved answer stays the source of truth.
                    if (ok && userId === id) await storage.set(keyFor(id), 'agreed').catch(() => { heldThisSession.add(id); });
                    return ok;
                })
                .finally(() => {
                    pending = null;
                    pendingFor = null;
                });
            if (!(await pending)) throw new ConsentDeclinedError();
        },
    };
}

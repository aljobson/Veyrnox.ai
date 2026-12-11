// First run (N3): a short welcome shown once, then never again on this phone. The only thing stored is a versioned
// "seen" flag; nothing about the person. Version 2 introduces the Mobbin-inspired, input-first journey, so it must
// not inherit the completed flag from the older generic welcome.
export const FIRST_RUN_VERSION = 2;
export const FIRST_RUN_SLOT = `veyrnox.welcome.seen.v${FIRST_RUN_VERSION}`;

export const WELCOME_CARDS = ['hello', 'credits', 'start'] as const;
export type WelcomeCard = (typeof WELCOME_CARDS)[number];

export function hasSeenWelcome(raw: string | null | undefined): boolean {
    if (!raw) return false;
    try {
        const value = JSON.parse(raw) as { version?: unknown; seen?: unknown } | null;
        return !!value && !Array.isArray(value) && value.version === FIRST_RUN_VERSION && value.seen === true;
    } catch {
        return false;
    }
}

export const serializeSeen = (): string => JSON.stringify({ version: FIRST_RUN_VERSION, seen: true });

// The redirect to the welcome is sent at most once per launch, however many times its gate mounts: a screen that
// remounts in a loop must not send the person there again and again.
let welcomeRedirectSent = false;

export function claimWelcomeRedirect(): boolean {
    if (welcomeRedirectSent) return false;
    welcomeRedirectSent = true;
    return true;
}

// For tests.
export function resetWelcomeRedirect(): void {
    welcomeRedirectSent = false;
}

// The welcome never promises an entitlement from an account balance: new accounts start at zero.
export function creditsCardKeys(_free: number | null | undefined): { title: string; body: string; count: number | null } {
    return { title: 'welcome.credits.title', body: 'welcome.credits.generic', count: null };
}

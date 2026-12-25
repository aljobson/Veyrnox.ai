import { BASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, E2E_EMAIL, E2E_PASSWORD } from './env.mjs';

// Same key and shape as app/lib/authClient.js.
const STORAGE_KEY = 'veyrnox_supabase_session';
const ESSENTIAL_NOTICE_KEY = 'veyrnox_storage_notice';
const ESSENTIAL_NOTICE_ACK = 'ack-2026-10-referral';


// Password grant against staging Auth, outside the browser: staging has no
// CAPTCHA on sign-in, and the Turnstile widget cannot be solved headless.
async function signIn() {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: SUPABASE_ANON_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ email: E2E_EMAIL, password: E2E_PASSWORD }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) throw new Error(`e2e sign-in failed: ${res.status} ${data.error_code || data.code || ''}`);
    return {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
        user: data.user || null,
    };
}

/** Start the page signed in as the e2e account. */
export async function signedIn(page) {
    const session = await signIn();
    await page.context().addCookies([{ name: '__Host-veyrnox_refresh', value: session.refresh_token,
        url: BASE_URL, httpOnly: true, secure: true, sameSite: 'Strict' }]);
    await page.addInitScript(([sessionKey, sessionValue, noticeKey, noticeValue]) => {
        try {
            localStorage.setItem(sessionKey, sessionValue);
            localStorage.setItem(noticeKey, noticeValue);
        } catch { /* storage blocked: the test will fail on its own assertions */ }
    }, [
        STORAGE_KEY,
        JSON.stringify({ cookie_session: true, expires_at: session.expires_at, user: session.user }),
        ESSENTIAL_NOTICE_KEY,
        ESSENTIAL_NOTICE_ACK,
    ]);
}

/** Signed-out visitors and accounts without a plan can meet the plan offer: decline it, as a person would. */
export const declineOffer = page => page.addLocatorHandler(
    page.getByRole('dialog', { name: 'Subscribe to start creating' }),
    () => page.getByRole('dialog', { name: 'Subscribe to start creating' }).getByRole('button', { name: 'Not now' }).click());

import * as AppleAuthentication from 'expo-apple-authentication';

// Deleting an account also disconnects Sign in with Apple (ADR-0111 amendment 5). The server keeps no Apple token,
// so the phone asks Apple for a fresh one-time code and sends it with the deletion.

export function signsInWithApple(accessToken: string | null): boolean {
    const part = accessToken?.split('.')[1];
    if (!part) return false;
    try {
        const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
        const providers = (JSON.parse(json) as { app_metadata?: { providers?: unknown } }).app_metadata?.providers;
        return Array.isArray(providers) && providers.includes('apple');
    } catch {
        return false;
    }
}

// 'closed': the person dismissed Apple's sheet. 'none': Apple could not give a code, which must not stop a deletion.
export type AppleCode = { readonly kind: 'code'; readonly code: string } | { readonly kind: 'closed' } | { readonly kind: 'none' };

export async function requestAppleCode(): Promise<AppleCode> {
    try {
        const { authorizationCode } = await AppleAuthentication.signInAsync();
        return authorizationCode ? { kind: 'code', code: authorizationCode } : { kind: 'none' };
    } catch (err) {
        return (err as { code?: string }).code === 'ERR_REQUEST_CANCELED' ? { kind: 'closed' } : { kind: 'none' };
    }
}

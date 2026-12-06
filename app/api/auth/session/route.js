import { createBrowserSessionHandler } from '../../../../lib/browserSession.js';

export async function POST(req) {
    return createBrowserSessionHandler({
        supabaseUrl: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
        anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        // ADR-0395: secret API key (sb_secret_), used only to forward the browser's address on refresh.
        secretKey: process.env.SUPABASE_AUTH_SECRET_KEY,
    })(req);
}

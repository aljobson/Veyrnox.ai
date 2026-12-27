export function accessNoticeKey(account: { readonly network: string; readonly token_expires_at?: string | null }, now: number): 'app.publish.accessEnded' | 'app.publish.accessEnds' | null;
export function postFailureKey(lastError: string | null | undefined): string;

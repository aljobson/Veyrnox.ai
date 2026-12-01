// Response shapes of /api/v1/music/videos/*, copied from lib/musicVideoApi.js.
export interface VideoShot {
    readonly ordinal: number; readonly job_id: string; readonly state: 'queued' | 'running' | 'succeeded' | 'failed';
    readonly error_code: string | null; readonly credits: number; readonly refunded: boolean; readonly reused: boolean;
}
export interface VideoLedgerLine { readonly kind: 'shot' | 'join'; readonly ordinal: number | null; readonly type: 'debit' | 'refund'; readonly credits: number; readonly created_at: string }
export interface MusicVideo {
    readonly id: string; readonly idempotency_key: string; readonly status: 'debited' | 'joining' | 'stored' | 'failed' | 'cancelled';
    readonly aspect: '9:16' | '16:9'; readonly length_seconds: number; readonly song_title: string | null;
    readonly redo_of: string | null; readonly created_at: string; readonly shots: readonly VideoShot[];
    readonly join: { readonly job_id: string; readonly state: VideoShot['state']; readonly refunded: boolean };
    readonly receipt: readonly VideoLedgerLine[]; readonly charged_credits: number; readonly refunded_credits: number;
    readonly can_cancel: boolean; readonly can_redo: boolean;
}
export interface VideoPage { readonly videos: readonly MusicVideo[]; readonly next_before: string | null }
export interface VideoQuote {
    readonly quote_id: string; readonly total_credits: number; readonly balance: number; readonly affordable: boolean; readonly expires_at: string | null;
    readonly lines: readonly { readonly kind: 'shot' | 'join'; readonly ordinal?: number | null; readonly credits: number }[];
    readonly reused?: readonly number[];
}
export interface VideoFacts {
    readonly phase: 'shots' | 'waiting' | 'joining' | 'stored' | 'failed' | 'cancelled';
    readonly done: number; readonly total: number; readonly runningShots: number[]; readonly pendingRefundShots: number[];
    readonly joinRefundPending: boolean; readonly refundedShots: number[]; readonly keptShots: number[]; readonly reusedShots: number[];
    readonly failedShots: number[]; readonly joinRefunded: boolean; readonly joinOnly: boolean; readonly live: boolean;
}
// What the shared rules read: no status means that no answer arrived.
export interface VideoError { readonly code?: string; readonly status?: number; readonly retryAfter?: number; readonly body?: Record<string, unknown> }
export interface VideoRequest { method?: string; body?: string; signal?: AbortSignal; beforeSend?: () => void }
export type VideoGateway = <T = unknown>(path: string, init?: VideoRequest) => Promise<T>;

import type { MusicVideo, VideoQuote, VideoShot } from '../../src/lib/music/video/types';
export const ID = (n: number | string) => `${String(n).repeat(8).slice(0, 8)}-1111-4111-8111-111111111111`;
export const shot = (ordinal: number, over: Partial<VideoShot> = {}): VideoShot => ({ ordinal, job_id: ID(ordinal), state: 'succeeded', error_code: null, credits: 7, refunded: false, reused: false, ...over });
export const video = (over: Partial<MusicVideo> = {}): MusicVideo => ({
    id: ID(9), idempotency_key: ['mvp', 'fixture', 'one'].join('-'), status: 'debited', aspect: '9:16', length_seconds: 15, song_title: 'Salt', redo_of: null, created_at: '2026-12-01T10:00:00Z',
    shots: [shot(1), shot(2, { state: 'running' })], join: { job_id: ID(8), state: 'queued', refunded: false },
    receipt: [{ kind: 'shot', ordinal: 1, type: 'debit', credits: 7, created_at: '2026-12-01T10:00:00Z' }], charged_credits: 41, refunded_credits: 0, can_cancel: true, can_redo: false, ...over });
/** The case the phone must never misreport: the join is refunded and the shots stay charged. */
export const joinRefunded = () => video({ status: 'failed', shots: [shot(1), shot(2)], join: { job_id: ID(8), state: 'failed', refunded: true }, refunded_credits: 27, can_cancel: false, can_redo: true,
    receipt: [{ kind: 'shot', ordinal: 1, type: 'debit', credits: 7, created_at: '2026-12-01T10:00:00Z' }, { kind: 'shot', ordinal: 2, type: 'debit', credits: 7, created_at: '2026-12-01T10:00:00Z' },
        { kind: 'join', ordinal: null, type: 'debit', credits: 27, created_at: '2026-12-01T10:00:00Z' }, { kind: 'join', ordinal: null, type: 'refund', credits: 27, created_at: '2026-12-01T10:30:00Z' }] });
export const quote = (over: Partial<VideoQuote> = {}): VideoQuote => ({ quote_id: ID(2), total_credits: 41, balance: 500, affordable: true, expires_at: '2026-12-01T10:05:00Z',
    lines: [{ kind: 'shot', ordinal: 1, credits: 7 }, { kind: 'shot', ordinal: 2, credits: 7 }, { kind: 'join', credits: 27 }], ...over });
export const accepted = { request_id: ID(3), shot_job_ids: [ID(1)], join_job_id: ID(8), total_credits: 41, balance_after: 9 };
export const secrets = () => { const m = new Map<string, string>(); return { map: m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

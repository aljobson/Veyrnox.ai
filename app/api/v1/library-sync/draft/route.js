/**
 * PUT /api/v1/library-sync/draft — body { draft, base? }: replace the account's one unsent Create draft (ADR-0340). Words
 * and settings only; anything else in the draft is dropped, never stored.
 * DELETE /api/v1/library-sync/draft — body { base }, or none: remove it.
 *
 * `base` is the draft_updated_at the client last read (null: it saw no draft). With it, a save or delete is refused with
 * 409 draft_conflict when the account holds a different draft; a save or delete answers the new draft_updated_at. Without it the
 * write is unconditional, as older clients expect.
 * Errors: 400 body_invalid, 401, 404 not_found (flag off), 409 draft_conflict, 502 library_sync_unavailable, 503.
 */
import { NextResponse } from 'next/server';
import { cleanDraftBase, cleanDraftBody } from '../../../../../lib/librarySync.js';
import { gate, call, callIfMigrated, refused, fail, NO_STORE } from '../shared.js';

export async function PUT(req) {
    const g = gate(req);
    if (g.response) return g.response;
    let body;
    try { body = await req.json(); } catch { return fail('body_invalid', 400); }
    const clean = cleanDraftBody(body);
    const revision = cleanDraftBase(body);
    if (!clean.ok || !revision.ok) return fail('body_invalid', 400);
    const args = { p_auth_id: g.authId, p_draft: clean.draft };
    const unconditional = () => call('put_create_draft', args, g.cfg);
    const result = revision.conditional
        ? await callIfMigrated('put_create_draft_if', { ...args, p_base: revision.base }, g.cfg, unconditional)
        : await unconditional();
    if (result?.error === 'invalid_draft') return fail('body_invalid', 400);
    if (result?.error === 'draft_conflict') return fail('draft_conflict', 409);
    if (result?.ok !== true) return refused(result);
    const at = result.draft_updated_at;
    return NextResponse.json(typeof at === 'string' ? { ok: true, draft_updated_at: at } : { ok: true }, { headers: NO_STORE });
}

export async function DELETE(req) {
    const g = gate(req);
    if (g.response) return g.response;
    let revision = { ok: true, conditional: false };
    const text = await req.text();
    if (text) {
        try {
            const body = JSON.parse(text);
            revision = cleanDraftBase(body);
            if (revision.ok && (!revision.conditional || Object.keys(body).length !== 1)) revision = { ok: false };
        } catch { revision = { ok: false }; }
    }
    if (!revision.ok) return fail('body_invalid', 400);
    const args = { p_auth_id: g.authId };
    const unconditional = () => call('clear_create_draft', args, g.cfg);
    const result = revision.conditional
        ? await callIfMigrated('clear_create_draft_if', { ...args, p_base: revision.base }, g.cfg, unconditional)
        : await unconditional();
    if (result?.error === 'draft_conflict') return fail('draft_conflict', 409);
    if (result?.ok !== true) return refused(result);
    const at = result.draft_updated_at;
    return NextResponse.json(typeof at === 'string' ? { ok: true, draft_updated_at: at } : { ok: true }, { headers: NO_STORE });
}

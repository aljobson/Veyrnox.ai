'use client';

import { gatewayFetch } from '../veyrnox/_lib/gateway.js';
import { assertSocialBrandSnapshot } from './socialBrandSelection.js';
import { instant } from '../../lib/social/calendar.js';

export const CALENDAR_REQUEST_TIMEOUT_MS = 8000;

const roles = ['owner', 'manager', 'editor', 'viewer', 'analyst', 'reviewer'];
const writeRoles = ['owner', 'manager', 'editor'];
const writeConflicts = new Set(['POST_STARTED', 'SCHEDULE_CHANGED', 'POST_CHANGED', 'POST_BUSY', 'RESTORE_UNAVAILABLE']);
const definiteUnavailable = new Set(['calendar_not_open', 'supabase_not_configured']);
const changed = () => Object.assign(new Error('Calendar scope expired'), { code: 'brand_changed' });
const timedOutError = () => Object.assign(new Error('Calendar request timed out'), { status: 0, code: 'request_timeout' });
const unconfirmedWriteError = () => Object.assign(new Error('Unconfirmed calendar write'), { status: 0, code: 'uncertain_outcome' });

/**
 * Distinguish definite write refusals, sanitized server 503 busy/cancellation, and uncertain
 * transport/gateway/acknowledgment outcomes so dialogs never blindly replay an unconfirmed write.
 */
export function classifyCalendarWriteError(err) {
    const code = String(err?.body?.error || err?.code || '');
    const status = typeof err?.status === 'number' ? err.status : 0;
    if (writeConflicts.has(code)) return 'conflict';
    if (code === 'calendar_busy' && (status === 503 || status === 0)) return 'busy';
    if (code === 'rate_limited' || code === 'limit_reached' || status === 429) return 'rate_limited';
    if (status === 503 && definiteUnavailable.has(code)) return 'failed';
    if (code === 'uncertain_outcome' || code === 'request_timeout' || code === 'network_error' || status === 0 || status >= 500 ||
        code === 'internal' || code === 'gateway_error' || code === 'service_unavailable') {
        return 'uncertain';
    }
    return 'failed';
}

/**
 * Validate operation-specific write acknowledgments before reporting success.
 * Unreadable 200 bodies (gatewayFetch returns null), missing fields, non-boolean idempotent,
 * wrong-operation shapes, or mismatched schedule instants are treated as uncertain.
 */
export function verifyCalendarWriteAck(mode, data, scheduledAt) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    if (data.ok === false || data.error) return false;
    if (typeof data.idempotent !== 'boolean') return false;
    if (mode === 'reschedule') {
        return data.updated_at === undefined
            && instant(data.scheduled_at)
            && instant(scheduledAt)
            && Date.parse(data.scheduled_at) === Date.parse(scheduledAt);
    }
    if (mode === 'cancel') {
        return data.scheduled_at === undefined && instant(data.updated_at);
    }
    if (mode === 'restore') {
        return instant(data.updated_at)
            && instant(data.scheduled_at)
            && instant(scheduledAt)
            && Date.parse(data.scheduled_at) === Date.parse(scheduledAt);
    }
    return false;
}

export function calendarClient(snapshot, onLoss, options = {}) {
    let live = true, identity;
    const timeoutMs = Number.isFinite(options?.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : CALENDAR_REQUEST_TIMEOUT_MS;
    const activeControllers = new Set();
    const invalidatedRows = new WeakSet();
    const inFlightRows = new WeakSet();

    const retire = () => {
        live = false;
        for (const controller of [...activeControllers]) {
            activeControllers.delete(controller);
            try { controller.abort(); } catch { /* ignore abort errors */ }
        }
    };
    function current() {
        if (!live || !snapshot?.accountId) return false;
        try { assertSocialBrandSnapshot(snapshot); return true; }
        catch { return false; }
    }
    function lose() {
        if (current()) { retire(); onLoss(); }
        throw changed();
    }
    async function request(path, valid, init = {}) {
        const { signal: externalSignal, timeoutMs: callTimeoutMs, ...restInit } = init;
        const budget = Number.isFinite(callTimeoutMs) && callTimeoutMs > 0 ? callTimeoutMs : timeoutMs;
        const check = () => { if (!current() || !valid()) throw changed(); };
        check();
        if (externalSignal?.aborted) throw changed();

        const controller = new AbortController();
        activeControllers.add(controller);
        let timer = null;
        let timedOut = false;
        let settled = false;

        const onExternalAbort = () => controller.abort();
        if (externalSignal) externalSignal.addEventListener('abort', onExternalAbort, { once: true });

        const beforeSend = () => {
            if (timedOut || settled || controller.signal.aborted) throw changed();
            check();
        };

        const controlPromise = new Promise((_, reject) => {
            const onAbort = () => {
                if (!timedOut) reject(changed());
            };
            controller.signal.addEventListener('abort', onAbort, { once: true });
            timer = setTimeout(() => {
                timedOut = true;
                try { controller.abort(); } catch { /* ignore */ }
                reject(timedOutError());
            }, budget);
        });

        const fetchPromise = Promise.resolve().then(() =>
            gatewayFetch(path, { ...restInit, signal: controller.signal, beforeSend }, false, snapshot)
        );
        // Prevent unhandled rejections if controlPromise wins the race and fetch settles late.
        fetchPromise.catch(() => {});

        try {
            const data = await Promise.race([fetchPromise, controlPromise]);
            if (timedOut || controller.signal.aborted) throw timedOut ? timedOutError() : changed();
            check();
            return data;
        } catch (err) {
            if (timedOut) throw timedOutError();
            if (controller.signal.aborted) throw changed();
            const code = String(err?.body?.error || err?.code || '').toLowerCase();
            if ([401, 402].includes(err?.status) || (err?.status === 403 && code !== 'mfa_required') ||
                ['brand_not_found', 'brand_role_forbidden', 'forbidden', 'account_changed', 'brand_changed', 'invalid_brand_id', 'publish_plan_required', 'plan_required'].includes(code) &&
                (code !== 'brand_changed' || valid())) lose();
            check();
            throw err;
        } finally {
            settled = true;
            if (timer !== null) clearTimeout(timer);
            activeControllers.delete(controller);
            if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
        }
    }
    async function bootstrap() {
        const data = await request('/social/accounts', () => true);
        const { brand_id: brand, brandRole: role, planTier: tier } = data || {};
        if (!current()) throw changed();
        if (typeof brand !== 'string' || !brand.trim() || !roles.includes(role) ||
            (snapshot.brandId && snapshot.brandId !== brand)) lose();
        identity ||= Object.freeze({ brand, role, tier: tier || 'free' });
        return identity;
    }
    function verifyPage(data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
        if (!Array.isArray(data.posts)) return false;
        if (typeof data.brand_id !== 'string' || !data.brand_id.trim()) return false;
        if (data.brand_id !== identity.brand) return false;
        if (snapshot.brandId && data.brand_id !== snapshot.brandId) return false;
        if (typeof data.role !== 'string' || !roles.includes(data.role) || data.role !== identity.role) return false;
        if (data.next !== null && data.next !== undefined) {
            if (typeof data.next !== 'object' || typeof data.next.at !== 'string' || !data.next.at ||
                typeof data.next.id !== 'string' || !data.next.id) return false;
        }
        if (data.posts.some(row => !row || typeof row !== 'object' || (row.brand_id !== undefined && row.brand_id !== identity.brand))) {
            return false;
        }
        return true;
    }
    function isRowInvalidated(post) {
        return !!post && (invalidatedRows.has(post) || inFlightRows.has(post));
    }
    function rowAllowed(post, mode) {
        if (!current() || identity?.tier !== 'publish' || !writeRoles.includes(identity.role)) return false;
        if (!post?.id || invalidatedRows.has(post) || inFlightRows.has(post) ||
            (post.brand_id !== undefined && post.brand_id !== identity.brand)) return false;
        if (mode === 'restore') return post.can_restore === true && !!post.updated_at;
        if (mode === 'cancel') return post.can_cancel === true && !!post.updated_at;
        if (mode === 'reschedule') return post.can_reschedule === true && !!post.scheduled_at;
        return false;
    }
    async function list({ from, to, status, network, afterAt, afterId }, valid, signal) {
        if (identity?.tier !== 'publish') throw changed();
        const params = new URLSearchParams({ from, to });
        for (const [k, v] of Object.entries({ status, network, after_at: afterAt, after_id: afterId })) if (v) params.set(k, v);
        const data = await request('/social/calendar?' + params, valid, signal ? { signal } : {});
        if (!current() || !valid()) throw changed();
        if (!verifyPage(data)) lose();
        return { ...data, posts: data.posts.map(row => ({ ...row })) };
    }
    async function write(post, mode, scheduledAt, valid) {
        if (!['reschedule', 'restore', 'cancel'].includes(mode) || !valid() || !rowAllowed(post, mode)) throw changed();
        const stillValid = () => current() && valid();
        inFlightRows.add(post);
        const schedule = mode === 'reschedule';
        const body = schedule ? { expectedAt: post.scheduled_at, scheduledAt } :
            { action: mode, expectedUpdatedAt: post.updated_at, ...(mode === 'restore' ? { scheduledAt } : {}) };
        try {
            const data = await request('/social/posts/' + encodeURIComponent(post.id) + (schedule ? '/schedule' : ''),
                stillValid, { method: 'PATCH', body: JSON.stringify(body) });
            if (!stillValid()) throw changed();
            if (!verifyCalendarWriteAck(mode, data, scheduledAt)) {
                invalidatedRows.add(post);
                throw unconfirmedWriteError();
            }
            invalidatedRows.add(post);
            return data;
        } catch (err) {
            const kind = classifyCalendarWriteError(err);
            if (err?.code === 'brand_changed' || kind === 'conflict' || kind === 'busy' || kind === 'uncertain') {
                invalidatedRows.add(post);
            }
            throw err;
        } finally {
            inFlightRows.delete(post);
        }
    }
    return { current, retire, rowAllowed, isRowInvalidated, list, write, bootstrap };
}

'use client';
import { pluralKey, tOr } from '../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { useI18n } from '../../../../components/I18nProvider';

// Review of draft posts (ADR-0061 amendment, 0182): the weekly brand drafts
// wait here until the owner approves their batch. Nothing in a batch is
// published before then; discarding a draft cancels it.

import { useCallback, useEffect, useState } from 'react';
import { gatewayFetch } from '../../_lib/gateway.js';
import { NETWORKS } from '../../../lib/socialConnectClient.js';
import { ConfirmDialog } from '../../_components/ConfirmDialog';
import { approveDraftBatch, discardDrafts, listSocialDrafts } from '../../../lib/socialPostsClient.js';

const button = 'rounded-full border border-vx-border px-4 py-2 text-sm font-bold disabled:opacity-50';
const primaryButton = 'rounded-full bg-vx-accent text-vx-accent-ink px-4 py-2 text-sm font-bold disabled:opacity-50';
const networkLabel = (key) => NETWORKS.find((n) => n.key === key)?.label || key;

function groupByBatch(drafts) {
    const batches = new Map();
    for (const d of drafts) {
        if (!batches.has(d.draft_batch_id)) batches.set(d.draft_batch_id, []);
        batches.get(d.draft_batch_id).push(d);
    }
    return [...batches.entries()].map(([id, posts]) => ({ id, posts }));
}

function Preview({ media }) {
  const { t } = useI18n();
    const [url, setUrl] = useState(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let live = true;
        if (!media) return undefined;
        gatewayFetch(`/jobs/${encodeURIComponent(media.job_id)}/asset`)
            .then((a) => { if (live) setUrl(a.url); })
            .catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [media]);
    const box = 'h-24 w-24 shrink-0 rounded-lg bg-vx-panel overflow-hidden flex items-center justify-center';
    if (!media || failed) return <div className={`${box} text-xs text-vx-fg-muted`}>{t("app.publish.drafts.noPreview")}</div>;
    if (!url) return <div className={box} aria-busy="true" />;
    return media.media_type === 'video'
        ? <video src={url} className={`${box} object-cover`} muted playsInline controls preload="metadata" />
        : <img loading="lazy" decoding="async" src={url} alt="" className={`${box} object-cover`} />;
}

export function DraftReview({ onApproved }) {
  const { t, locale } = useI18n();
    const [drafts, setDrafts] = useState(null);
    const [approvalEnabled, setApprovalEnabled] = useState(true);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(null);
    const [confirm, setConfirm] = useState(null);

    const load = useCallback(async () => {
        setError('');
        try {
            const res = await listSocialDrafts();
            setDrafts(res.drafts || []);
            setApprovalEnabled(res.approvalEnabled !== false);
        } catch {
            setError(t('app.publish.drafts.loadFailed'));
        }
    }, [t]);
    useEffect(() => { load(); }, [load]);

    async function act(key, fn, message) {
        setBusy(key); setError('');
        try {
            const out = await fn();
            await load();
            return out;
        } catch (err) {
            setError(err?.body?.error === 'awaiting_review' ? t('app.publish.drafts.awaitingReview') : message);
            return null;
        } finally {
            setBusy(null);
        }
    }

    if (drafts === null && !error) return <p className="text-sm text-vx-fg-muted">{t("cinema.titlePage.loading")}</p>;
    const batches = groupByBatch(drafts || []);
    const ready = (batch) => batch.posts.filter((p) => p.awaiting_review !== true).length;

    function discard() {
        const { batchId, postId } = confirm;
        setConfirm(null);
        act(`discard:${postId || batchId}`, () => discardDrafts(batchId, postId),
            postId ? t("app.publish.drafts.discardFailed") : t("app.publish.drafts.discardBatchFailed"));
    }

    return <div className="space-y-6">
        {error && <p role="alert" className="text-sm text-vx-danger">{error}</p>}
        {confirm && <ConfirmDialog tone="danger" title={confirm.postId ? t('app.publish.drafts.discardConfirm') : t('app.publish.drafts.discardAllConfirm')}
            body={t('app.publish.drafts.discardConfirmBody')} confirmLabel={confirm.postId ? t('app.publish.drafts.discard') : t('app.publish.drafts.discardAll')}
            onConfirm={discard} onCancel={() => setConfirm(null)} />}
        {!approvalEnabled && <p className="text-sm text-vx-fg-muted">{t("app.publish.drafts.paused")}</p>}
        {drafts && batches.length === 0 && (
            <p className="text-sm text-vx-fg-muted">{approvalEnabled ? t("app.publish.drafts.emptyWeekly") : t("app.publish.drafts.empty")}</p>
        )}
        {batches.map((batch) => (
            <div key={batch.id} className="rounded-xl border border-vx-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <span className="text-sm font-bold text-vx-fg">{t(pluralKey(t, locale, 'app.publish.drafts.count', batch.posts.length), { count: locale === 'en' ? batch.posts.length : batch.posts.length.toLocaleString(localeTag(locale)) })}</span>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button" className={button} disabled={busy !== null}
                            onClick={() => setConfirm({ batchId: batch.id })}
                        >
                            {busy === `discard:${batch.id}` ? t("app.publish.drafts.discarding") : t("app.publish.drafts.discardAll")}
                        </button>
                        {ready(batch) > 0 ? <button
                            type="button" className={primaryButton} disabled={busy !== null || !approvalEnabled}
                            onClick={async () => {
                                const out = await act(`approve:${batch.id}`, () => approveDraftBatch(batch.id), t("app.publish.drafts.approveBatchFailed"));
                                if (out && onApproved) onApproved(out);
                            }}
                        >
                            {busy === `approve:${batch.id}` ? t("app.publish.drafts.approving") : t('app.publish.drafts.approve', { count: locale === 'en' ? ready(batch) : ready(batch).toLocaleString(localeTag(locale)) })}
                        </button> : <span className="self-center text-sm text-vx-fg-muted">{t('app.publish.drafts.awaitingReview')}</span>}
                    </div>
                </div>
                <ul className="space-y-3">
                    {batch.posts.map((p) => (
                        <li key={p.id} className="flex gap-3">
                            <Preview media={(p.media || [])[0]} />
                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-vx-fg-muted">
                                    {new Date(p.scheduled_at).toLocaleString(localeTag(locale))} · {(p.networks || []).map(network => tOr(t, `app.publish.network.${network}`, networkLabel(network))).join(', ')}
                                </p>
                                {p.global_text && <p className="text-sm text-vx-fg mt-1 wrap-break-word">{p.global_text}</p>}
                                {p.awaiting_review === true && ready(batch) > 0 && <p className="mt-1 text-xs text-vx-fg-muted">{t('app.publish.drafts.awaitingReview')}</p>}
                                <button
                                    type="button" className="mt-2 text-xs font-bold text-vx-fg-muted underline disabled:opacity-50"
                                    disabled={busy !== null}
                                    onClick={() => setConfirm({ batchId: batch.id, postId: p.id })}
                                >
                                    {busy === `discard:${p.id}` ? t("app.publish.drafts.discarding") : t("app.publish.drafts.discard")}
                                </button>
                            </div>
                        </li>
                    ))}
                </ul>
            </div>
        ))}
    </div>;
}

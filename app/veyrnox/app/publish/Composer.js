'use client';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { useI18n } from '../../../../components/I18nProvider';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import DeviceUploads from './DeviceUploads.js';
import CarouselSelection from './CarouselSelection.js';
import { orderedMediaSignature, selectionLimit, selectionBlocker, toggleMedia } from '../../../../lib/social/carouselSelection.js';
import NetworkLogo from './NetworkLogo.js';
import { JobThumb } from '../../_components/JobThumb.js';
import { gatewayFetch } from '../../_lib/gateway.js';
import { ownedPublishUpload } from '../../_lib/editorDelivery.mjs';
import { postFailureKey } from '../../_lib/publishPresentation.js';
import { MAX_SCHEDULE_AHEAD_MS } from '../../../../lib/social/scheduleLimit.js';
import { NETWORKS } from '../../../lib/socialConnectClient.js';
import { createSocialApproval, createSocialPost, listSocialPosts, newIdempotencyKey } from '../../../lib/socialPostsClient.js';
import { ContentPresets, MediaPicker } from './ComposerPickers.js';
import { usePublishBrandKit } from './usePublishBrandKit.js';
import { brandHashtagAction } from '../../../../lib/social/brandHashtags.js';
import { ConfirmDialog } from '../../_components/ConfirmDialog';
import { cancelCandidate, pendingSchedule } from '../../../lib/publishCancellation.js';
import { calendarClient, classifyCalendarWriteError } from '../../../lib/calendarClient.js';
import { getSocialBrandSnapshot, onSocialBrandChange, assertSocialBrandSnapshot } from '../../../lib/socialBrandSelection.js';
import { confirmSocialQueueSlot, listSocialQueues, reserveSocialQueueSlot } from '../../../lib/socialQueuesClient.js';
import { futureLocalSchedule, localInput, minimumFutureLocalInput } from '../../../../lib/social/calendar.js';
import { hasUnsavedPost, setUnsavedPost } from './unsavedPost.js';
import { blocksImplicitSubmit } from '../../../../lib/publishFormKeys.js';
import { Icon } from '../../_components/Icon';
import { celebrateWin } from '../../_lib/celebrateWin';

const button = 'rounded-full border border-vx-border px-4 py-2 text-sm font-bold disabled:opacity-50';
const primaryButton = 'rounded-full bg-vx-accent text-vx-accent-ink px-4 py-2 text-sm font-bold disabled:opacity-50';

function networkLabel(key) {
    return NETWORKS.find((n) => n.key === key)?.label || key;
}

function captionLength(network, value) {
    return network === 'bluesky'
        ? [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(value)].length
        : [...value].length;
}

function defaultScheduleValue() {
    return localInput(Date.now() + 60 * 60 * 1000);
}

export function Composer({ accounts, onScheduled, initialJobId = null, initialUploadId = null, reusablePost = null, uploadsEnabled = false, carouselEnabled = false, youtubeVisibilityEnabled = false, scheduleEnabled = true, multiAccountEnabled = true, presetsEnabled = false, queuesEnabled = false, approvalsEnabled = false, variantsEnabled = false }) {
  const { t, locale } = useI18n();
    const number = value => locale === 'en' ? value : Number(value).toLocaleString(localeTag(locale));
    const networkName = key => tOr(t, `app.publish.network.${key}`, networkLabel(key));
    const activeAccounts = (accounts || []).filter((a) => a.status === 'active' && a.publishingEnabled !== false && (a.supportedMedia || NETWORKS.find((n) => n.key === a.network)?.media.filter(type => type !== 'video' || a.network === 'youtube'))?.length);
    const [selectedAccountIds, setSelectedAccountIds] = useState(() => new Set());
    const [caption, setCaption] = useState('');
    const [networkText, setNetworkText] = useState({});
    const [previewNetwork, setPreviewNetwork] = useState('');
    const [youtubeVisibility, setYoutubeVisibility] = useState('private');
    const hasYoutube = activeAccounts.some((a) => a.network === 'youtube' && selectedAccountIds.has(a.id));
    const brandKit = usePublishBrandKit();
    const [scheduledAt, setScheduledAt] = useState(defaultScheduleValue);
    const [mediaItems, setMediaItems] = useState([]);
    const selectedMedia = mediaItems[0] || null;
    const hasTiktokVideo = mediaItems.some(item => item.mediaType === 'video') && activeAccounts.some(a => a.network === 'tiktok' && selectedAccountIds.has(a.id));
    const setSelectedMedia = item => setMediaItems(item ? [item] : []);
    const [loadingMedia, setLoadingMedia] = useState(!!initialJobId || !!initialUploadId);
    const [mediaError, setMediaError] = useState('');
    const [uploading, setUploading] = useState(false);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const submittingRef = useRef(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [queues, setQueues] = useState(null);
    const [queueId, setQueueId] = useState('');
    const [reviewerEmails, setReviewerEmails] = useState('');
    const [approvalPolicy, setApprovalPolicy] = useState('all');
    const [reviewLinks, setReviewLinks] = useState([]);
    const idempotencyKey = useRef(newIdempotencyKey());

    const unsaved = Boolean(caption.trim() || Object.values(networkText).some((text) => text.trim()));
    useEffect(() => {
        if (!unsaved) return undefined;
        setUnsavedPost(true);
        const warn = (event) => { if (!hasUnsavedPost()) return; event.preventDefault(); event.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => { setUnsavedPost(false); window.removeEventListener('beforeunload', warn); };
    }, [unsaved]);

    useEffect(() => {
        if (!queuesEnabled) return;
        let active = true;
        listSocialQueues().then((result) => { if (active) setQueues((result.queues || []).filter((queue) => queue.enabled)); })
            .catch(() => { if (active) setQueues([]); });
        return () => { active = false; };
    }, [queuesEnabled]);

    useEffect(() => {
        if (!initialJobId) return;
        let cancelled = false;
        (async () => {
            try {
                if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(initialJobId)) throw new Error('invalid_job');
                const asset = await gatewayFetch(`/jobs/${encodeURIComponent(initialJobId)}/asset`);
                const type = asset.mime_type?.split('/')[0];
                if (!asset.url || !['image', 'video'].includes(type)) throw new Error('unsupported_media');
                if (cancelled) return;
                setSelectedMedia({ jobId: initialJobId, thumbUrl: asset.url, mediaType: type });
            } catch {
                if (!cancelled) setMediaError(t("app.publish.composer.jobUnavailable"));
            } finally {
                if (!cancelled) setLoadingMedia(false);
            }
        })();
        return () => { cancelled = true; };
    }, [initialJobId, t]);

    useEffect(() => {
        if (!initialUploadId || initialJobId) return;
        let active = true;
        Promise.resolve().then(async () => {
            if (!active) return null;
            if (!uploadsEnabled) throw new Error('uploads_disabled');
            setLoadingMedia(true);
            return ownedPublishUpload(gatewayFetch, initialUploadId);
        }).then(media => {
            if (active && media) { setSelectedMedia(media); setMediaError(''); }
        }).catch(() => { if (active) setMediaError(uploadsEnabled ? t("app.publish.composer.uploadUnavailable") : t("app.publish.composer.uploadClosed")); })
            .finally(() => { if (active) setLoadingMedia(false); });
        return () => { active = false; };
    }, [initialUploadId, initialJobId, uploadsEnabled, t]);

    useEffect(() => {
        if (!reusablePost?.reuseKey) return;
        let active = true;
        Promise.resolve().then(async () => {
            if (!active) return;
            const sources = reusablePost.media || [];
            setCaption(reusablePost.global_text || '');
            setNetworkText(Object.fromEntries((reusablePost.targets || []).filter((target) => target.text_override).map((target) => [target.network, target.text_override])));
            setSelectedAccountIds(new Set((reusablePost.targets || []).map((target) => target.account_id).filter((id) => activeAccounts.some((account) => account.id === id))));
            setSuccess(t("app.publish.composer.reused"));
            setError(''); setMediaError(''); setSelectedMedia(null);
            idempotencyKey.current = newIdempotencyKey();
            if (!sources.length) { setMediaError(t("app.publish.composer.noReusableMedia")); return; }
            setLoadingMedia(true);
            const media = await Promise.all(sources.map(source => source.job_id
                ? gatewayFetch(`/jobs/${encodeURIComponent(source.job_id)}/asset`).then(asset => ({ jobId: source.job_id, thumbUrl: asset.url, mediaType: source.media_type }))
                : uploadsEnabled && source.upload_id ? ownedPublishUpload(gatewayFetch, source.upload_id)
                    : Promise.reject(new Error('media_unavailable'))));
            if (active) { setMediaItems(media); }
        }).catch(() => { if (active) setMediaError(t("app.publish.composer.mediaUnavailable")); })
            .finally(() => { if (active) setLoadingMedia(false); });
        return () => { active = false; };
    // activeAccounts is derived from the account prop; the reuse key is the intentional trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reusablePost?.reuseKey, uploadsEnabled, t]);

    const selectedAccounts = activeAccounts.filter(account => selectedAccountIds.has(account.id));
    const queueAccounts = activeAccounts.filter(account => (queues || []).find(queue => queue.id === queueId)?.account_ids.includes(account.id));
    const previewAccounts = queueId ? queueAccounts : selectedAccounts;
    const maxMedia = selectionLimit(previewAccounts, carouselEnabled);
    const blocker = selectionBlocker(previewAccounts, mediaItems, carouselEnabled);
    const blockerText = blocker ? blocker.network ? t('app.publish.carousel.blocked', { network: networkName(blocker.network) }) : t('app.publish.carousel.closed') : '';
    const signature = useRef('');
    function chooseMedia(item) {
        setMediaItems(old => toggleMedia(old, item, maxMedia));
        setMediaError('');
    }
    const selectedNetworks = [...new Set(activeAccounts.filter((account) => selectedAccountIds.has(account.id)).map((account) => account.network))];
    const activePreviewNetwork = selectedNetworks.includes(previewNetwork) ? previewNetwork : selectedNetworks[0] || '';

    const brandHashtags = brandHashtagAction(caption, brandKit.data?.kit?.hashtags || [], [...selectedAccounts, ...queueAccounts].map(account => account.network), networkText);
    function addBrandHashtags() {
        try { assertSocialBrandSnapshot(brandKit.snapshot); } catch { return; }
        if (brandHashtags.disabled) return;
        const next = brandHashtags.caption;
        if (next.length > 4000) { setError(t('app.publish.brandKit.captionFull')); return; }
        for (const account of [...selectedAccounts, ...queueAccounts]) {
            const network = NETWORKS.find(n => n.key === account.network);
            if (network && captionLength(network.key, networkText[network.key] || next) > network.captionLimit) {
                setError(t('app.publish.composer.captionLimit', { network: networkName(network.key), count: number(network.captionLimit) })); return;
            }
        }
        setCaption(next); setError('');
    }

    function toggleAccount(id) {
        setSelectedAccountIds((prev) => {
            if (!multiAccountEnabled && !prev.has(id)) return new Set([id]);
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    }

    async function onSubmit(e) {
        e.preventDefault();
        if (submittingRef.current) return;
        setError(''); setSuccess(''); setReviewLinks([]);
        const mode = e.nativeEvent.submitter?.value;
        const destinations = mode === 'queue' ? queueAccounts : selectedAccounts;
        const submitBlocker = selectionBlocker(destinations, mediaItems, carouselEnabled);
        if (destinations.length === 0) { setError(t("app.publish.composer.pickAccount")); return; }
        if (submitBlocker) { setError(submitBlocker.network ? t('app.publish.carousel.blocked', { network: networkName(submitBlocker.network) }) : t('app.publish.carousel.closed')); return; }
        if (!selectedMedia) { setError(t("app.publish.composer.pickMedia")); return; }
        for (const account of destinations) {
            const network = NETWORKS.find((n) => n.key === account?.network);
            if (mediaItems.some(item => !(account?.supportedMedia || network?.media.filter(type => type !== 'video' || account?.network === 'youtube'))?.includes(item.mediaType))) { setError(t('app.publish.composer.unsupported', { network: network?.key ? networkName(network.key) : t('app.publish.composer.accountFallback') })); return; }
            const effectiveCaption = networkText[network.key] || caption;
            const length = captionLength(network.key, effectiveCaption);
            if (length > network.captionLimit) { setError(t('app.publish.composer.captionLimit', { network: networkName(network.key), count: number(network.captionLimit) })); return; }
        }
        const publishNow = mode === 'now';
        const useQueue = mode === 'queue';
        const useApproval = mode === 'review';
        if (useQueue && !queueId) { setError(t("app.publish.composer.queueRequired")); return; }
        const schedule = futureLocalSchedule(scheduledAt);
        if (!publishNow && !useQueue && !schedule) {
            setError(t("app.publish.composer.futureRequired")); return;
        }
        if (!publishNow && !useQueue && Date.parse(schedule) - Date.now() > MAX_SCHEDULE_AHEAD_MS) { setError(t("app.publish.composer.scheduleTooFar")); return; }
        const reviewers = reviewerEmails.split(/[\n,;]/).map((email) => email.trim().toLowerCase()).filter(Boolean);
        if (useApproval && (reviewers.length < 1 || reviewers.length > 10 || reviewers.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))) {
            setError(t("app.publish.composer.reviewersRequired")); return;
        }
        const nextSignature = JSON.stringify([orderedMediaSignature(mediaItems), [...selectedAccountIds].sort(), caption, mode,
            publishNow ? null : useQueue ? queueId : scheduledAt, Object.entries(networkText).sort(([a], [b]) => a.localeCompare(b)),
            youtubeVisibility, useApproval ? [...reviewers].sort() : [], useApproval ? approvalPolicy : null]);
        if (signature.current !== nextSignature) { signature.current = nextSignature; idempotencyKey.current = newIdempotencyKey(); }
        submittingRef.current = true;
        setSubmitting(mode);
        try {
            const reservation = useQueue ? await reserveSocialQueueSlot(queueId, idempotencyKey.current) : null;
            if (reservation) {
                const reserved = reservation.account_ids.map(id => activeAccounts.find(account => account.id === id));
                if (reserved.some(account => !account)) { setError(t('app.publish.composer.pickAccount')); return; }
                const blocked = selectionBlocker(reserved, mediaItems, carouselEnabled);
                if (blocked) { setError(blocked.network ? t('app.publish.carousel.blocked', { network: networkName(blocked.network) }) : t('app.publish.carousel.closed')); return; }
            }
            const payload = {
                ...(publishNow ? { publishNow: true } : { scheduledAt: useQueue ? reservation.scheduled_at : schedule }),
                globalText: caption,
                ...(variantsEnabled ? { networkText: Object.fromEntries(Object.entries(networkText).filter(([network, text]) => selectedNetworks.includes(network) && text.trim())) } : {}),
                ...(hasYoutube && youtubeVisibilityEnabled ? { youtubeVisibility } : {}),
                idempotencyKey: idempotencyKey.current,
                accountIds: useQueue ? reservation.account_ids : [...selectedAccountIds],
                media: mediaItems.map(item => ({ mediaType: item.mediaType, ...(item.uploadId ? { uploadId: item.uploadId } : { jobId: item.jobId }) })),
            };
            const result = useApproval
                ? await createSocialApproval({ ...payload, reviewers, policy: approvalPolicy })
                : await createSocialPost(payload);
            if (reservation) await confirmSocialQueueSlot(reservation.assignment_id, result.post_id);
            const done = useApproval ? t("app.publish.composer.reviewCreated") : publishNow ? t("app.publish.composer.queued") : useQueue ? t("app.publish.composer.queueAdded") : t("app.publish.composer.scheduled");
            setSuccess(done);
            if (!useApproval) celebrateWin(done);
            setReviewLinks(result.review_links || []);
            setCaption(''); setNetworkText({}); setPreviewNetwork(''); setSelectedAccountIds(new Set()); setSelectedMedia(null);
            setScheduledAt(defaultScheduleValue());
            setQueueId('');
            setYoutubeVisibility('private');
            if (!useApproval) setReviewerEmails('');
            idempotencyKey.current = newIdempotencyKey();
            onScheduled?.();
        } catch (err) {
            const code = err?.code === 'rate_limited' ? 'rate_limited' : err?.body?.error;
            setError(tOr(t, `app.publish.composer.error.${code}`, t('app.publish.composer.submitFailed')));
        } finally {
            submittingRef.current = false;
            setSubmitting(false);
        }
    }

    return (
        <form onSubmit={onSubmit} onKeyDown={(e) => { if (blocksImplicitSubmit(e)) e.preventDefault(); }} className="space-y-4">
            <div>
                <div className="text-sm font-bold mb-2">{t("app.publish.composer.postTo")}</div>
                {!activeAccounts.length && <p className="text-sm text-vx-fg-muted">{t("app.publish.composer.connectFirst")}</p>}
                <ul className="flex flex-wrap gap-2">
                    {activeAccounts.map((a) => {
                        const on = selectedAccountIds.has(a.id);
                        return (
                            <li key={a.id}>
                                <button
                                    type="button"
                                    aria-pressed={on}
                                    data-testid={`publish-account-${a.id}`} onClick={() => toggleAccount(a.id)}
                                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-bold ${on ? 'border-vx-accent text-vx-accent' : 'border-vx-border text-vx-fg'}`}
                                >
                                    <NetworkLogo network={a.network} className="h-4 w-4" />
                                    {networkName(a.network)}: {a.display_name || a.external_account_id}
                                </button>
                            </li>
                        );
                    })}
                </ul>
                {!multiAccountEnabled && activeAccounts.length > 1 && <p className="mt-2 text-xs text-vx-fg-muted">{t("app.publish.composer.freeSingle")}{' '}<Link href="/app/publish/plan" className="font-bold text-vx-accent underline">{t("app.publish.composer.upgradeMulti")}</Link>.</p>}
            </div>

            {hasTiktokVideo && <p className="text-sm text-vx-fg-muted">{t("app.publish.composer.tiktokDraft")}</p>}

            {hasYoutube && <div>
                {youtubeVisibilityEnabled ? <>
                    <label htmlFor="youtube-visibility" className="text-sm font-bold mb-2 block">{t("app.publish.composer.youtubeVisibility")}</label>
                    <select id="youtube-visibility" value={youtubeVisibility} onChange={(e) => setYoutubeVisibility(e.target.value)} disabled={Boolean(submitting)} className="rounded-lg border border-vx-border bg-transparent px-3 py-2 text-sm">
                        <option value="private">{t("app.publish.composer.private")}</option>
                        <option value="unlisted">{t("app.publish.composer.unlisted")}</option>
                        <option value="public">{t("app.publish.composer.public")}</option>
                    </select>
                    <p className="text-sm text-vx-fg-muted mt-2">{youtubeVisibility === 'private' ? t("app.publish.composer.youtubePrivate") : youtubeVisibility === 'unlisted' ? t("app.publish.composer.youtubeUnlisted") : t("app.publish.composer.youtubePublic")}{' '}{t("app.publish.composer.youtubeOnly")}</p>
                </> : <p className="text-sm text-vx-fg-muted">{t("app.publish.composer.youtubePublicDefault")}</p>}
            </div>}

            <div>
                <label htmlFor="publish-caption" className="text-sm font-bold mb-2 block">{t("app.publish.composer.caption")}</label>
                <textarea
                    id="publish-caption" data-testid="publish-caption"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value.slice(0, 4000))}
                    rows={4}
                    className="w-full rounded-xl border border-vx-border bg-transparent p-3 text-sm"
                    placeholder={t("app.publish.composer.writeCaption")}
                />
                {brandKit.data?.linked && brandKit.data.kit?.voice && <p className="mt-2 text-sm text-vx-fg-muted">{t('app.publish.brandKit.voiceHint', { voice: brandKit.data.kit.voice })}</p>}
                {brandKit.data?.linked && brandKit.data.kit?.hashtags?.length > 0 && <button type="button" className={`${button} min-h-11 focus-visible:outline focus-visible:outline-vx-accent`} disabled={Boolean(submitting) || brandHashtags.disabled} onClick={addBrandHashtags}>{t('app.publish.brandKit.addHashtags')}</button>}
                {brandKit.data?.linked && brandKit.data.kit?.hashtags?.length > 0 && brandHashtags.hasVariants && <p className="mt-2 text-xs text-vx-fg-muted">{t('app.publish.brandKit.variantsUnchanged')}</p>}
            </div>

            {variantsEnabled && selectedNetworks.length > 0 && <section aria-label={t("app.publish.composer.platformCaptions")} className="rounded-xl border border-vx-border p-4 space-y-3">
                <div>
                    <h3 className="text-sm font-bold">{t("app.publish.composer.customize")}</h3>
                </div>
                <div role="tablist" aria-label={t("app.publish.composer.platformPreview")} className="flex flex-wrap gap-2">
                    {selectedNetworks.map((network) => <button key={network} type="button" role="tab" aria-selected={activePreviewNetwork === network}
                        onClick={() => setPreviewNetwork(network)} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-bold ${activePreviewNetwork === network ? 'border-vx-accent text-vx-accent' : 'border-vx-border'}`}>
                        <NetworkLogo network={network} className="h-4 w-4" />{networkName(network)}
                    </button>)}
                </div>
                {activePreviewNetwork && (() => {
                    const network = NETWORKS.find((item) => item.key === activePreviewNetwork);
                    const override = networkText[activePreviewNetwork] || '';
                    const effective = override || caption;
                    const length = captionLength(activePreviewNetwork, effective);
                    const names = activeAccounts.filter((account) => selectedAccountIds.has(account.id) && account.network === activePreviewNetwork).map((account) => account.display_name || account.external_account_id);
                    return <div className="grid gap-4 lg:grid-cols-2">
                        <div>
                            <label htmlFor={`platform-caption-${activePreviewNetwork}`} className="mb-2 block text-sm font-bold">{t('app.publish.composer.networkCaption', { network: networkName(network.key) })}</label>
                            <textarea id={`platform-caption-${activePreviewNetwork}`} rows={4} value={override}
                                onChange={(event) => setNetworkText((current) => ({ ...current, [activePreviewNetwork]: event.target.value }))}
                                placeholder={t('app.publish.composer.mainCaptionFor', { network: networkName(network.key) })} className="w-full rounded-xl border border-vx-border bg-transparent p-3 text-sm" />
                            <div className="mt-1 flex justify-between text-xs text-vx-fg-muted"><span>{override ? t("app.publish.composer.customCaption") : t("app.publish.composer.usingMain")}</span><span className={length > network.captionLimit ? 'text-vx-danger' : ''}>{number(length)} / {number(network.captionLimit)}</span></div>
                        </div>
                        <article aria-label={t('app.publish.composer.postPreview', { network: networkName(network.key) })} className="overflow-hidden rounded-xl border border-vx-border bg-vx-panel">
                            <header className="flex items-center gap-2 border-b border-vx-border p-3 text-sm font-bold"><NetworkLogo network={activePreviewNetwork} className="h-5 w-5" /><span>{names.join(', ')}</span></header>
                            {selectedMedia?.thumbUrl && (selectedMedia.mediaType === 'video'
                                ? <video src={selectedMedia.thumbUrl} muted playsInline preload="metadata" className="aspect-video w-full object-cover" />
                                : <img src={selectedMedia.thumbUrl} alt={t("app.publish.composer.selectedPreview")} className="aspect-video w-full object-cover" />)}
                            <p className="whitespace-pre-wrap break-words p-3 text-sm">{effective || t("app.publish.composer.captionPreview")}</p>
                        </article>
                    </div>;
                })()}
            </section>}

            {presetsEnabled && <ContentPresets accounts={activeAccounts} caption={caption} selectedAccountIds={selectedAccountIds}
                onApply={(nextCaption, accountIds) => { setCaption(nextCaption); setNetworkText({}); setPreviewNetwork(''); setSelectedAccountIds(new Set(accountIds)); setError(''); setSuccess(''); idempotencyKey.current = newIdempotencyKey(); }} />}

            <div>
                <div className="text-sm font-bold mb-2">{t("app.publish.composer.media")}</div>
                <div className="flex flex-wrap items-center gap-3 mb-2">
                    <button type="button" disabled={loadingMedia || uploading} className={button} onClick={() => setPickerOpen((v) => !v)}>
                        {selectedMedia ? t("app.publish.composer.change") : t("app.publish.composer.fromLibrary")}
                    </button>
                    {selectedMedia?.thumbUrl && (selectedMedia.mediaType === 'video'
                        ? <video src={selectedMedia.thumbUrl} aria-label={t("app.publish.composer.selectedVideo")} controls playsInline className="h-24 w-40 rounded-sm object-contain" />
                        : <img src={selectedMedia.thumbUrl} alt={t("app.publish.composer.selectedImage")} className="h-10 w-10 rounded-sm object-cover" />)}
                </div>
                {loadingMedia && <p role="status" className="text-sm text-vx-fg-muted">{t("app.publish.composer.loadingGeneration")}</p>}
                {mediaError && <p role="alert" className="text-sm text-vx-danger">{mediaError}</p>}
                <CarouselSelection items={mediaItems} onChange={setMediaItems} max={maxMedia} disabled={uploading || Boolean(submitting)} />
                {blockerText && <p role="alert" className="text-sm text-vx-danger">{blockerText}</p>}
                {uploadsEnabled && <DeviceUploads selected={mediaItems} max={maxMedia} onBusyChange={setUploading} onSelect={(items) => { setMediaItems(items); setMediaError(''); }} />}
                {pickerOpen && (
                    <MediaPicker
                        selected={mediaItems}
                        disabled={uploading || Boolean(submitting)}
                        onSelect={chooseMedia}
                    />
                )}
            </div>

            {scheduleEnabled ? <div>
                <label htmlFor="publish-schedule" className="text-sm font-bold mb-2 block">{t("app.publish.composer.scheduleFor")}</label>
                <input id="publish-schedule" type="datetime-local" min={minimumFutureLocalInput()} value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} className="rounded-lg border border-vx-border bg-transparent px-3 py-2 text-sm" />
                <p className="mt-1 text-xs text-vx-fg-muted">{t("app.publish.composer.localTime")}</p>
            </div> : <p className="rounded-xl border border-vx-accent/40 bg-vx-accent/[0.06] p-3 text-sm text-vx-fg-body">
                {t("app.publish.composer.freeNow")}{' '}<Link href="/app/publish/plan" className="font-bold text-vx-accent underline">{t("app.publish.composer.upgradeSchedule")}</Link>.
            </p>}

            {queuesEnabled && <div>
                <label htmlFor="publish-queue" className="text-sm font-bold mb-2 block">{t("app.publish.composer.queue")}</label>
                <div className="flex flex-wrap gap-3">
                    <select id="publish-queue" value={queueId} disabled={Boolean(submitting) || queues === null} onChange={(e) => { const id=e.target.value;setQueueId(id);const queue=(queues||[]).find((item)=>item.id===id);if(queue)setSelectedAccountIds(new Set(queue.account_ids.filter((accountId)=>activeAccounts.some((account)=>account.id===accountId)))); }} className="rounded-lg border border-vx-border bg-transparent px-3 py-2 text-sm">
                        <option value="">{queues===null?t("app.publish.composer.queuesLoading"):queues.length?t("app.publish.composer.queueChoose"):t("app.publish.composer.queuesEmpty")}</option>
                        {(queues||[]).map((queue)=><option key={queue.id} value={queue.id}>{queue.name}</option>)}
                    </select>
                    <Link href="/app/publish/queues" className="self-center text-sm font-bold text-vx-accent underline">{t("app.publish.composer.queuesManage")}</Link>
                </div>
                <p className="mt-2 text-xs text-vx-fg-muted">{t("app.publish.composer.queueInfo")}</p>
            </div>}

            {approvalsEnabled && <div className="rounded-xl border border-vx-border p-4">
                <label htmlFor="publish-reviewers" className="text-sm font-bold mb-2 block">{t("app.publish.composer.reviewers")}</label>
                <textarea id="publish-reviewers" data-testid="publish-reviewers" rows={2} value={reviewerEmails} onChange={(event) => setReviewerEmails(event.target.value)} className="w-full rounded-lg border border-vx-border bg-transparent px-3 py-2 text-sm" placeholder={t("app.publish.composer.reviewerExamples")} />
                <div className="mt-3 flex flex-wrap items-center gap-3"><label htmlFor="publish-approval-policy" className="text-sm font-bold">{t("app.publish.composer.approvalRule")}</label><select id="publish-approval-policy" value={approvalPolicy} onChange={(event) => setApprovalPolicy(event.target.value)} className="rounded-lg border border-vx-border bg-transparent px-3 py-2 text-sm"><option value="all">{t("app.publish.composer.everyone")}</option><option value="any">{t("app.publish.composer.anyone")}</option></select></div>
                <p className="mt-2 text-xs text-vx-fg-muted">{t("app.publish.composer.reviewersInfo")}</p>
            </div>}

            {error && <p role="alert" className="text-sm text-vx-danger">{error}</p>}
            {success && <p data-testid="publish-success" className="text-sm text-vx-accent">{success}</p>}
            {reviewLinks.length > 0 && <ul aria-label={t("app.publish.composer.reviewLinks")} className="space-y-2 rounded-xl border border-vx-border p-3">{reviewLinks.map((link) => <li key={link.email} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-bold">{link.email}</span><button type="button" className={button} onClick={() => navigator.clipboard.writeText(link.url)}>{t("app.publish.composer.copyReviewLink")}</button></li>)}</ul>}

            <div className="flex flex-wrap gap-3">
                <button data-testid="publish-submit-now" type="submit" value="now" formNoValidate disabled={submitting || loadingMedia || uploading || !activeAccounts.length} className={primaryButton}>
                    {submitting === 'now' ? t("cinema.creatorApplication.submitting") : t("publish.plan.rowPostNow")}
                </button>
                {scheduleEnabled && <button data-testid="publish-submit-schedule" type="submit" value="schedule" disabled={submitting || loadingMedia || uploading || !activeAccounts.length} className={button}>
                    {submitting === 'schedule' ? t("app.publish.composer.scheduling") : t("app.publish.composer.schedulePost")}
                </button>}
                {queuesEnabled && <button data-testid="publish-submit-queue" type="submit" value="queue" formNoValidate disabled={submitting || loadingMedia || uploading || !activeAccounts.length || !queueId} className={button}>
                    {submitting === 'queue' ? t("app.publish.composer.adding") : t("app.publish.composer.addToQueue")}
                </button>}
                {approvalsEnabled && <button data-testid="publish-submit-review" type="submit" value="review" disabled={submitting || loadingMedia || uploading || !activeAccounts.length} className={button}>
                    {submitting === 'review' ? t("app.publish.composer.creatingReview") : t("app.publish.composer.sendForApproval")}
                </button>}
            </div>
            <p className="text-xs text-vx-fg-muted">{t("app.publish.composer.nowInfo")}{scheduleEnabled ? t("app.publish.composer.scheduleInfo") : ''}{' '}{t("app.publish.composer.publishingTime")}</p>
        </form>
    );
}

// 'delivered' (TikTok's MEDIA_UPLOAD outcome, ADR-0061 Phase 5) means the
// content reached the creator's TikTok inbox as a draft — not itself a
// live post, so it gets its own honest label rather than reading as
// "published".


function TargetBadge({ target }) {
  const { t } = useI18n();
    const tone = target.publish_status === 'published' || target.publish_status === 'delivered' ? 'text-vx-accent'
        : target.publish_status === 'failed' ? 'text-vx-danger' : 'text-vx-fg-muted';
    return (
        <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${tone}`}>
            <NetworkLogo network={target.network} className="h-3.5 w-3.5" />
            {tOr(t, `app.publish.network.${target.network}`, networkLabel(target.network))}: {tOr(t, `app.publish.composer.status.${target.publish_status}`, target.publish_status)}
            {target.platform_post_url && target.publish_status === 'published' && (
                <> · <a href={target.platform_post_url} target="_blank" rel="noreferrer" className="underline">{t("app.publish.composer.view")}</a></>
            )}
        </span>
    );
}

// The first attached creation stands for the post; a carousel shows how many more follow.
function PostThumbs({ media }) {
    const items = Array.isArray(media) ? media : [];
    const first = items.find((m) => m.job_id) || null;
    if (!items.length) return null;
    return (
        <span className="relative shrink-0">
            {first ? <JobThumb jobId={first.job_id} size={56} /> : <span aria-hidden="true" className="inline-flex h-14 w-14 items-center justify-center rounded-lg bg-vx-panel text-xl text-vx-fg-muted"><Icon name={items[0].media_type === 'video' ? 'play' : 'image'} size={20} /></span>}
            {items.length > 1 && <span aria-hidden="true" className="absolute -top-1 -end-1 rounded-full bg-vx-accent px-1.5 text-[10px] font-bold text-vx-accent-ink">{items.length}</span>}
        </span>
    );
}

const POSTS_PAGE = 50;

export function ScheduledPosts({ refreshToken, scheduleEnabled = true, onReuse }) {
  const { t, locale } = useI18n();
    const [posts, setPosts] = useState(null);
    const [query, setQuery] = useState('');
    const [calendarOpen, setCalendarOpen] = useState(false);
    const [cancel, setCancel] = useState(null);
    const [notice, setNotice] = useState('');
    const [checking, setChecking] = useState(false);
    const scope = useRef(null);
    const busy = useRef(false);
    const [loadError, setLoadError] = useState('');
    const [hasMore, setHasMore] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);

    const load = useCallback(async () => {
        scope.current?.client.retire();
        const snapshot = getSocialBrandSnapshot();
        const view = { client: calendarClient(snapshot, () => setLoadError(t('app.publish.calendar.accessChanged'))) };
        scope.current = view;
        setLoadError(''); setCancel(null); setPosts(null); setChecking(false); setHasMore(false); setLoadingMore(false); busy.current = false;
        try {
            const res = await listSocialPosts({ limit: POSTS_PAGE, brandSnapshot: snapshot });
            if (scope.current !== view || !view.client.current()) return;
            if (!res?.brand_id || (snapshot.brandId && snapshot.brandId !== res.brand_id)) throw new Error('brand_changed');
            view.brand = res.brand_id;
            view.role = res.brandRole;
            setPosts(res.posts || []);
            setHasMore(res.posts?.length === POSTS_PAGE);
            setCalendarOpen(res.calendarEnabled === true);
        } catch {
            if (scope.current === view) setLoadError(t("app.publish.composer.postsLoad"));
        }
    }, [t]);
    useEffect(() => {
        let active = true;
        const stop = onSocialBrandChange(() => { setNotice(''); load(); });
        queueMicrotask(() => { if (active) load(); });
        return () => { active = false; stop(); scope.current?.client.retire(); scope.current = null; };
    }, [load, refreshToken]);

    async function loadMore() {
        const view = scope.current;
        const last = posts[posts.length - 1];
        const valid = () => scope.current === view && view?.client.current();
        if (loadingMore || !valid()) return;
        setLoadingMore(true); setNotice('');
        try {
            const res = await listSocialPosts({ limit: POSTS_PAGE, beforeCreatedAt: last.created_at, beforeId: last.id, brandSnapshot: getSocialBrandSnapshot() });
            if (!valid()) return;
            const older = res.posts || [];
            setPosts((current) => [...current, ...older.filter((post) => !current.some((item) => item.id === post.id))]);
            setHasMore(older.length === POSTS_PAGE);
        } catch {
            if (valid()) setNotice(t("app.publish.composer.postsLoad"));
        } finally {
            if (valid()) setLoadingMore(false);
        }
    }

    // The history row lacks updated_at and claim state. Obtain a fresh, scoped
    // Calendar row before offering confirmation. Only v2 can authorize a write.
    async function prepareCancel(post) {
        const view = scope.current;
        if (!view?.client.current() || busy.current) return;
        const valid = () => scope.current === view && view.client.current();
        busy.current = true; setChecking(true); setNotice('');
        try {
            const row = await cancelCandidate(view, post, valid);
            setCancel({ view, row });
        } catch {
            if (valid()) setNotice(t('app.publish.calendar.cancelFailed'));
        } finally {
            if (valid()) { busy.current = false; setChecking(false); }
        }
    }
    async function confirmCancel() {
        const { view, row } = cancel;
        const valid = () => scope.current === view && view.client.current();
        if (busy.current || !valid()) return;
        busy.current = true; setChecking(true); setCancel(null);
        try {
            await view.client.write(row, 'cancel', undefined, valid);
            if (valid()) { setNotice(t('app.publish.calendar.canceled')); await load(); }
        } catch (error) {
            if (valid()) setLoadError(classifyCalendarWriteError(error) === 'uncertain'
                ? t('app.publish.calendar.uncertainOutcome') : t('app.publish.calendar.cancelFailed'));
        }
    }

    if (loadError) return <div><p role="alert" className="text-sm text-vx-danger">{loadError}</p>
        <button type="button" className={button} onClick={load}>{t('app.publish.developer.refresh')}</button></div>;
    if (posts === null) return <p className="text-sm text-vx-fg-muted">{t("cinema.titlePage.loading")}</p>;

    const visible = posts.filter((post) => !query || `${post.global_text || ''} ${(post.targets || []).map((target) => networkLabel(target.network)).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
    return (
        <div>
        <div className="mb-4 flex flex-wrap items-center gap-3">
            {calendarOpen && scheduleEnabled && <Link href="/app/publish/calendar" className="text-sm text-vx-accent underline">{t("app.publish.composer.openCalendar")}</Link>}
            {scheduleEnabled && posts.length > 0 && <label className="ms-auto text-sm"><span className="sr-only">{t("app.publish.composer.searchPosts")}</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("app.publish.composer.searchPosts")} className="rounded-full border border-vx-border bg-transparent px-4 py-2 text-sm" /></label>}
        </div>
        {notice && <p role="status">{notice}</p>}
        {cancel && <ConfirmDialog tone="danger" title={t('app.publish.calendar.cancelQuestion')}
            body={`${cancel.row.global_text || t('app.publish.calendar.mediaPost')} · ${new Date(cancel.row.scheduled_at).toLocaleString(localeTag(locale))}. ${t('app.publish.calendar.cancelHelp')}`}
            confirmLabel={t('app.publish.calendar.cancelPost')} cancelLabel={t('app.publish.calendar.keepScheduled')}
            onConfirm={confirmCancel} onCancel={() => setCancel(null)} />}
        {posts.length === 0 && <p className="text-sm text-vx-fg-muted">{t("app.publish.composer.postsEmpty")}</p>}
        {posts.length > 0 && visible.length === 0 && <p className="text-sm text-vx-fg-muted">{t("app.publish.composer.noMatches")}</p>}
        <ul className="space-y-3">
            {visible.map((p) => (
                <li key={p.id} className="rounded-xl border border-vx-border p-3">
                    <div className="flex items-center justify-between gap-3 mb-2">
                        <span className="text-xs font-bold text-vx-fg-muted">
                            {tOr(t, `app.publish.composer.status.${p.status}`, p.status)} · {new Date(p.scheduled_at).toLocaleString(localeTag(locale))}
                        </span>
                        {calendarOpen && scheduleEnabled && onReuse && pendingSchedule(p) &&
                            <button type="button" className={button} disabled={checking} onClick={() => prepareCancel(p)}>{t('app.publish.calendar.cancelPost')}</button>}
                        {scheduleEnabled && onReuse && (p.media || []).length > 0 && <button type="button" className={button} onClick={() => onReuse?.(p)}>{t("app.publish.composer.reuse")}</button>}
                    </div>
                    <div className="flex gap-3">
                        <PostThumbs media={p.media} />
                        <div className="min-w-0 flex-1">
                            {p.global_text && <p className="text-sm text-vx-fg mb-2 line-clamp-2">{p.global_text}</p>}
                            <div className="flex flex-wrap gap-x-3 gap-y-1">
                                {(p.targets || []).map((target) => <TargetBadge key={target.id} target={target} />)}
                            </div>
                            {(p.targets || []).filter((target) => target.publish_status === 'failed').map((target) => <p key={target.id} className="mt-2 text-xs text-vx-fg-body">
                                <strong>{tOr(t, `app.publish.network.${target.network}`, networkLabel(target.network))}:</strong> {t(postFailureKey(target.last_error))}
                            </p>)}
                        </div>
                    </div>
                </li>
            ))}
        </ul>
        {hasMore && <button type="button" className={`${button} mt-4`} disabled={loadingMore} onClick={loadMore}>{loadingMore ? t("cinema.titlePage.loading") : t("app.publish.composer.loadMore")}</button>}
        </div>
    );
}

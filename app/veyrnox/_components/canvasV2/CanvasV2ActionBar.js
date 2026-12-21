'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { gatewayFetch } from '../../_lib/gateway';
import { allowedStaticSrc } from '../../_lib/canvasV2Graph.mjs';
import { CANVAS_V2_EXAMPLE_ASSETS } from '../../_lib/canvasV2Examples.mjs';

const item = 'inline-flex min-h-11 shrink-0 min-w-11 items-center justify-center whitespace-nowrap rounded-xl px-3 text-xs font-bold text-[#F7F8FA] hover:bg-[#202227] focus-visible:outline-2 focus-visible:outline-vx-accent aria-disabled:cursor-not-allowed aria-disabled:text-[#6B7080]';

function Action({ label, href, onClick, disabled, hint, download }) {
  if (disabled) return <span role="button" aria-disabled="true" tabIndex={0} title={hint} aria-label={`${label}. ${hint}`} className={item}>{label}</span>;
  if (href) return download ? <a href={href} download className={item}>{label}</a> : <Link href={href} className={item}>{label}</Link>;
  return <button type="button" onClick={onClick} className={item}>{label}</button>;
}

/**
 * The floating bar above a selected card. Every action opens another studio or acts locally; none of them spends
 * credits. Upscale opens Create with the upscale model, where the price shows before anything is sent.
 */
export function CanvasV2ActionBar({ node, onExpand, onComment, onRemove, onNotice }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const jobId = node.media?.jobId;
  const staticSrc = allowedStaticSrc(node.media?.staticSrc, CANVAS_V2_EXAMPLE_ASSETS) ? node.media.staticSrc : null;
  const hasMedia = Boolean(jobId || staticSrc);
  const needs = t('app.canvasV2.action.needsResult');
  const exampleOnly = t('app.canvasV2.action.exampleOnly');
  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const asset = await gatewayFetch(`/jobs/${encodeURIComponent(jobId)}/asset`);
      if (!asset?.url) throw new Error('asset_unavailable');
      window.open(asset.url, '_blank', 'noopener');
    } catch {
      onNotice(t('app.canvasV2.mediaUnavailable'));
    } finally { setBusy(false); }
  };
  return <div role="toolbar" aria-label={t('app.canvasV2.actions')} className="flex min-w-0 max-w-[min(92vw,44rem)] items-center gap-0.5 overflow-x-auto rounded-2xl border border-[#34373F] bg-[#111216] p-1 shadow-[0_8px_24px_rgba(0,0,0,.45)]">
    {node.type === 'image' && <Action label={t('app.canvasV2.action.upscale')} href={jobId ? '/app/create?model=topaz-upscale' : undefined} disabled={!jobId} hint={staticSrc ? exampleOnly : needs} />}
    {node.type === 'video' && <Action label={t('app.canvasV2.action.clip')} href={jobId ? `/app/editor?job=${encodeURIComponent(jobId)}&name=${encodeURIComponent(node.title)}` : undefined} disabled={!jobId} hint={staticSrc ? exampleOnly : needs} />}
    <Action label={t('app.canvasV2.action.comment')} onClick={onComment} />
    <Action label={t('app.canvasV2.action.chat')} href={jobId ? `/app/chat?asset=${encodeURIComponent(jobId)}` : undefined} disabled={!jobId} hint={staticSrc ? exampleOnly : needs} />
    <Action label={t('app.canvasV2.action.save')} onClick={() => onNotice(t('app.canvasV2.action.savedHint'))} disabled={!jobId} hint={staticSrc ? exampleOnly : needs} />
    {staticSrc
      ? <Action label={t('app.canvasV2.action.download')} href={staticSrc} download />
      : <Action label={t('app.canvasV2.action.download')} onClick={download} disabled={!jobId} hint={needs} />}
    <Action label={t('app.canvasV2.action.expand')} onClick={onExpand} disabled={!hasMedia} hint={needs} />
    <Action label={t('app.canvasV2.action.remove')} onClick={onRemove} />
  </div>;
}

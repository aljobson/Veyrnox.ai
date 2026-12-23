'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { gatewayFetch } from '../../_lib/gateway';
import { allowedStaticSrc } from '../../_lib/canvasV2Graph.mjs';
import { CANVAS_V2_EXAMPLE_ASSETS } from '../../_lib/canvasV2Examples.mjs';
import { Icon } from '../Icon';
import { ICON_BUTTON } from './CanvasV2Popover';

function Action({ icon, label, href, onClick, disabled, hint, download }) {
  const face = <Icon name={icon} size={18} />;
  if (disabled) return <span role="button" aria-disabled="true" tabIndex={0} title={`${label}. ${hint}`} aria-label={`${label}. ${hint}`} className={ICON_BUTTON}>{face}</span>;
  if (href) return download ? <a href={href} download title={label} aria-label={label} className={ICON_BUTTON}>{face}</a> : <Link href={href} title={label} aria-label={label} className={ICON_BUTTON}>{face}</Link>;
  return <button type="button" onClick={onClick} title={label} aria-label={label} className={ICON_BUTTON}>{face}</button>;
}

const Divider = () => <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-[#34373F]" />;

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
  return <div role="toolbar" aria-label={t('app.canvasV2.actions')} className="flex max-w-full items-center overflow-x-auto rounded-2xl bg-[#111216] p-1 shadow-[0_8px_24px_rgba(0,0,0,.45)]">
    {node.type === 'image' && <Action icon="hd" label={t('app.canvasV2.action.upscale')} href={jobId ? '/app/create?model=topaz-upscale' : undefined} disabled={!jobId} hint={staticSrc ? exampleOnly : needs} />}
    {node.type === 'video' && <Action icon="scissors" label={t('app.canvasV2.action.clip')} href={jobId ? `/app/editor?job=${encodeURIComponent(jobId)}&name=${encodeURIComponent(node.title)}` : undefined} disabled={!jobId} hint={staticSrc ? exampleOnly : needs} />}
    {['image', 'video'].includes(node.type) && <Divider />}
    <Action icon="chat" label={t('app.canvasV2.action.comment')} onClick={onComment} />
    <Action icon="at" label={t('app.canvasV2.action.chat')} href={jobId ? `/app/chat?asset=${encodeURIComponent(jobId)}` : undefined} disabled={!jobId} hint={staticSrc ? exampleOnly : needs} />
    <Action icon="folderPlus" label={t('app.canvasV2.action.save')} onClick={() => onNotice(t('app.canvasV2.action.savedHint'))} disabled={!jobId} hint={staticSrc ? exampleOnly : needs} />
    <Divider />
    {staticSrc
      ? <Action icon="download" label={t('app.canvasV2.action.download')} href={staticSrc} download />
      : <Action icon="download" label={t('app.canvasV2.action.download')} onClick={download} disabled={!jobId} hint={needs} />}
    <Action icon="arrowsOut" label={t('app.canvasV2.action.expand')} onClick={onExpand} disabled={!hasMedia} hint={needs} />
    <Action icon="trash" label={t('app.canvasV2.action.remove')} onClick={onRemove} />
  </div>;
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { gatewayFetch } from '../../../_lib/gateway';
import { useAssetUrl } from '../../../_lib/useAssetUrl';
import { AssetFooter } from '../../AssetFooter';
import { AssetLoadStatus } from '../../AssetLoadStatus';
import { VideoDelete } from './VideoDelete';
import { VideoError, useVideoText } from './VideoParts';
import { useCinemaPreview } from '../../../social-cinema/preview';

// A paused video at 0 can stay black in some browsers; stepping just past it paints the first frame as a poster.
const FIRST_FRAME_SECONDS = 0.001;

/** One stored file of the video: its player, download, how long it is kept and the report link. */
export function VideoClip({ jobId, label, aspect, modelId = 'veo-3.1-lite-kie', preload = 'metadata', canDelete = false, onDeleted }) {
  const { t } = useVideoText();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    setError(null);
    return gatewayFetch(`/jobs/${encodeURIComponent(jobId)}/asset`).then(setAsset, setError);
  }, [jobId]);
  useEffect(() => { void load(); }, [load]);
  const [deleted, setDeleted] = useState(false);
  const source = useAssetUrl(jobId, asset?.url);
  // The creator workspace says "not open yet" without the Cinema preview, so the post link would be a dead end (UAT L-4).
  const cinemaOpen = useCinemaPreview();
  const showFirstFrame = (event) => { const video = event.currentTarget; if (video.paused && video.currentTime === 0) video.currentTime = FIRST_FRAME_SECONDS; };
  if (deleted) return <p role="status" className="p-4 text-sm text-vx-fg-muted">{t('app.music.video.clip.deleted')}</p>;
  if (error?.code === 'held') return <p className="p-4 text-sm text-vx-fg-muted">{t('app.music.video.clip.held')}</p>;
  if (error && [404, 410].includes(error.status)) return <p className="p-4 text-sm text-vx-fg-muted">{t('app.music.video.clip.gone')}</p>;
  if (error) return <VideoError error={error} onRetry={load} className="m-4" />;
  return (
    <>
      <div className="relative bg-black">
        {source.url ? <video controls playsInline preload={preload} src={`${source.url}#t=${FIRST_FRAME_SECONDS}`} onError={source.onError} onLoadedMetadata={showFirstFrame} onLoadedData={source.onLoad} aria-label={label} className={aspect === '16:9' ? 'aspect-video w-full' : 'mx-auto aspect-9/16 max-h-160 max-w-full'} />
          : <div aria-hidden="true" className={`vx-shimmer bg-vx-panel ${aspect === '16:9' ? 'aspect-video w-full' : 'mx-auto aspect-9/16 max-h-160 max-w-full'}`} />}
        <AssetLoadStatus asset={source} />
      </div>
      {asset ? <div className="space-y-3 pt-3">
        <AssetFooter row={{ job_id: jobId, model_id: modelId, state: 'succeeded', has_asset: true, asset_url: source.url, mime_type: asset.mime_type, asset_expires_at: asset.asset_expires_at }} />
        {cinemaOpen ? <div data-testid="music-video-stream-box" className="rounded-2xl border border-vx-border bg-vx-base/55 p-4">
          <p className="text-sm font-bold text-vx-fg">Keep it private or choose to post it.</p>
          <p className="mt-1 text-xs leading-5 text-vx-fg-muted">Nothing appears in AI Social Streaming until you opt in and complete the creator review flow.</p>
          <Link href="/social-cinema/creator?kind=music-video" data-testid="music-video-stream-opt-in" className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-vx-accent px-4 text-sm font-black text-vx-accent hover:bg-vx-accent/10">Post to AI Social Streaming</Link>
        </div> : null}
        {canDelete ? <VideoDelete jobId={jobId} label={label} onDeleted={() => { setDeleted(true); onDeleted?.(); }} /> : null}
      </div> : null}
    </>
  );
}

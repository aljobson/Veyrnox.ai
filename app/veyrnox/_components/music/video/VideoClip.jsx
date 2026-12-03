'use client';

import { useCallback, useEffect, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { useAssetUrl } from '../../../_lib/useAssetUrl';
import { AssetFooter } from '../../AssetFooter';
import { AssetLoadStatus } from '../../AssetLoadStatus';
import { VideoDelete } from './VideoDelete';
import { VideoError, useVideoText } from './VideoParts';

/** One stored file of the video: its player, download, how long it is kept and the report link. */
export function VideoClip({ jobId, label, aspect, modelId = 'veo-3.1-lite-kie', canDelete = false, onDeleted }) {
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
  if (deleted) return <p role="status" className="p-4 text-sm text-vx-fg-muted">{t('app.music.video.clip.deleted')}</p>;
  if (error?.code === 'held') return <p className="p-4 text-sm text-vx-fg-muted">{t('app.music.video.clip.held')}</p>;
  if (error && [404, 410].includes(error.status)) return <p className="p-4 text-sm text-vx-fg-muted">{t('app.music.video.clip.gone')}</p>;
  if (error) return <VideoError error={error} onRetry={load} className="m-4" />;
  return (
    <>
      <div className="relative bg-black">
        {source.url ? <video controls playsInline preload="metadata" src={`${source.url}#t=0.001`} onError={source.onError} onLoadedData={source.onLoad} aria-label={label} className={aspect === '16:9' ? 'aspect-video w-full' : 'mx-auto aspect-9/16 max-h-160 max-w-full'} />
          : <div aria-hidden="true" className={`vx-shimmer bg-vx-panel ${aspect === '16:9' ? 'aspect-video w-full' : 'mx-auto aspect-9/16 max-h-160 max-w-full'}`} />}
        <AssetLoadStatus asset={source} />
      </div>
      {asset ? <div className="pt-3"><AssetFooter row={{ job_id: jobId, model_id: modelId, state: 'succeeded', has_asset: true, asset_url: source.url, mime_type: asset.mime_type, asset_expires_at: asset.asset_expires_at }} />{canDelete ? <VideoDelete jobId={jobId} label={label} onDeleted={() => { setDeleted(true); onDeleted?.(); }} /> : null}</div> : null}
    </>
  );
}

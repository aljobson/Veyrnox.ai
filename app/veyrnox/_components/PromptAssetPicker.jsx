'use client';

import { useRef } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { Icon } from './Icon';

function assetIcon(kind) {
  if (kind === 'image') return 'image';
  if (kind === 'video') return 'film';
  return 'music';
}

export function PromptAssetPicker({
  accept,
  assets = [],
  disabled = false,
  hint,
  label,
  multiple = false,
  onChoose,
  onRemove,
}) {
  const { t } = useI18n();
  const input = useRef(null);
  const buttonLabel = label || t('app.music.promptAssets.attach');

  return (
    <section data-testid="prompt-asset-picker" aria-label={t('app.music.promptAssets.region')} className="rounded-2xl border border-dashed border-vx-border-boost bg-vx-base p-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => input.current?.click()} disabled={disabled}
          className="vx-press inline-flex min-h-11 items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-4 text-sm font-bold text-vx-fg hover:border-vx-accent disabled:cursor-not-allowed disabled:opacity-40">
          <Icon name="paperclip" size={16} />
          {buttonLabel}
        </button>
        <input ref={input} type="file" accept={accept} multiple={multiple} onChange={onChoose} disabled={disabled} className="sr-only" />
        {hint ? <p className="min-w-56 flex-1 text-xs leading-5 text-vx-fg-muted">{hint}</p> : null}
      </div>

      {assets.length ? (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label={t('app.music.promptAssets.list')}>
          {assets.map((asset) => (
            <li key={asset.id} className="flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-vx-border bg-vx-panel py-1.5 ps-2 pe-1.5">
              {asset.previewUrl && asset.kind === 'image' ? (
                <img src={asset.previewUrl} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-vx-panel-raised text-vx-accent"><Icon name={assetIcon(asset.kind)} size={16} /></span>
              )}
              <span className="min-w-0"><strong className="block max-w-48 truncate text-xs text-vx-fg">{asset.label}</strong>{asset.detail ? <span className="block text-[10px] text-vx-fg-muted">{asset.detail}</span> : null}</span>
              <button type="button" onClick={() => onRemove?.(asset.id)} aria-label={t('app.music.promptAssets.remove', { name: asset.label })}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-vx-fg-muted hover:bg-vx-panel-raised hover:text-vx-fg"><Icon name="close" size={16} /></button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

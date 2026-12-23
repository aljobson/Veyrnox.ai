'use client';

import { useRef } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { Icon } from './Icon';
import { pluralKey } from '../../../lib/i18n/translate.mjs';

function assetIcon(kind) {
  if (kind === 'image') return 'image';
  if (kind === 'video') return 'film';
  return 'music';
}

export function PromptAssetPicker({
  accept,
  assets = [],
  disabled = false,
  error = '',
  hint,
  label,
  multiple = false,
  onChoose,
  onLibrary,
  onRemove,
}) {
  const { t, locale } = useI18n();
  const input = useRef(null);
  const usesLibrary = assets.some((asset) => asset.fromLibrary);
  const buttonLabel = label || t('app.music.promptAssets.attach');

  return (
    <section data-testid="prompt-asset-picker" aria-label={t('app.music.promptAssets.region')} className="rounded-2xl border border-dashed border-vx-border-boost bg-vx-base p-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => input.current?.click()} disabled={disabled}
          className="vx-press inline-flex min-h-11 items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-4 text-sm font-bold text-vx-fg hover:border-vx-accent disabled:cursor-not-allowed disabled:opacity-40">
          <span aria-hidden="true"><Icon name="paperclip" size={16} /></span>
          {buttonLabel}
        </button>
        <input ref={input} type="file" accept={accept} multiple={multiple} onChange={onChoose} disabled={disabled} aria-label={buttonLabel} tabIndex={-1} className="sr-only" />
        {onLibrary ? <button type="button" onClick={onLibrary} disabled={disabled}
          className="vx-press inline-flex min-h-11 items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-4 text-sm font-bold text-vx-fg hover:border-vx-accent disabled:cursor-not-allowed disabled:opacity-40">
          {t('app.create.sources.library')}
        </button> : null}
        {hint ? <p className="min-w-56 flex-1 text-xs leading-5 text-vx-fg-muted">{hint}</p> : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-vx-border pt-3 text-xs font-semibold">
        <span className="text-vx-fg-muted">{assets.length ? t(pluralKey(t, locale, 'app.music.promptAssets.count', assets.length), { count: assets.length }) : t('app.music.promptAssets.none')}</span>
        <span className="break-words text-vx-fg-body"><Icon name="dot" size={10} className="inline-block text-vx-accent" /> {t(usesLibrary ? 'app.create.sources.libraryReady' : 'app.music.promptAssets.local')}</span>
      </div>
      {error ? <p role="alert" className="mt-2 rounded-xl border border-vx-danger/35 bg-vx-danger/[0.06] px-3 py-2 text-xs leading-5 text-vx-danger">{error}</p> : null}

      {assets.length ? (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label={t('app.music.promptAssets.attached')}>
          {assets.map((asset) => (
            <li key={asset.id} className="flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-vx-border bg-vx-panel py-1.5 ps-2 pe-1.5">
              {asset.previewUrl && asset.kind === 'image' ? (
                <img src={asset.previewUrl} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-vx-panel-raised text-vx-accent"><Icon name={assetIcon(asset.kind)} size={16} /></span>
              )}
              <span className="min-w-0"><strong className="block max-w-48 truncate text-xs text-vx-fg">{asset.label}</strong>{asset.detail ? <span className="block text-[10px] text-vx-fg-muted">{asset.detail}</span> : null}</span>
              <button type="button" onClick={() => onRemove?.(asset.id)} aria-label={t('app.music.promptAssets.remove', { name: asset.label })}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-vx-fg-muted hover:bg-vx-panel-raised hover:text-vx-fg"><span aria-hidden="true" tabIndex={-1}><Icon name="close" size={16} /></span></button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

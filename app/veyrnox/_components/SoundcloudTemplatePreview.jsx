'use client';

import { useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { gatewayFetch } from '../_lib/gateway.js';

// A server answer carries its error code in the body; a request that never got an answer has no status.
function previewErrorMessage(caught, t) {
  if (caught?.status === undefined) return t('app.templates.soundcloud.networkError');
  const code = caught.body?.error;
  const key = `app.templates.soundcloud.error.${code}`;
  if (typeof code === 'string' && t(key) !== key) return t(key);
  return t('app.templates.soundcloud.genericError');
}

export function SoundcloudTemplatePreview() {
  const { t } = useI18n();
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      const body = await gatewayFetch(
        `/api/v1/music/soundcloud-preview?url=${encodeURIComponent(url.trim())}`,
      );
      setPreview(body.preview);
    } catch (caught) {
      setError(previewErrorMessage(caught, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="soundcloud-preview-title" className="mt-16 border-t border-vx-border pt-10">
      <h2 id="soundcloud-preview-title" className="text-2xl font-semibold">{t('app.templates.soundcloud.title')}</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-vx-fg-muted">{t('app.templates.soundcloud.intro')}</p>

      <form onSubmit={handleSubmit} className="mt-5 flex max-w-3xl flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="soundcloud-preview-url">{t('app.templates.soundcloud.inputLabel')}</label>
        <input
          id="soundcloud-preview-url"
          type="url"
          inputMode="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder={t('app.templates.soundcloud.placeholder')}
          required
          className="min-h-11 flex-1 rounded-lg border border-vx-border bg-vx-panel px-4 text-sm"
        />
        <button
          type="submit"
          disabled={busy || !url.trim()}
          className="min-h-11 rounded-lg bg-vx-accent px-5 text-sm font-semibold text-vx-accent-ink disabled:opacity-50"
        >
          {busy ? t('app.templates.soundcloud.checking') : t('app.templates.soundcloud.submit')}
        </button>
      </form>

      {error ? <p role="alert" className="mt-4 text-sm text-vx-fg-muted">{error}</p> : null}

      {preview ? (
        <article className="mt-6 max-w-3xl rounded-xl border border-vx-border bg-vx-panel p-5">
          <iframe
            title={t('app.templates.soundcloud.playerTitle', { title: preview.title })}
            src={preview.embedUrl}
            width="100%"
            height="166"
            loading="lazy"
            allow="autoplay"
            className="rounded-lg"
          />
          <p className="mt-4 text-sm font-semibold">
            {t('app.templates.soundcloud.attribution', { title: preview.title, creator: preview.creator })}
          </p>
          <a
            href={preview.linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-block text-sm text-vx-accent underline"
          >
            {t('app.templates.soundcloud.openLink')}
          </a>
          <button
            type="button"
            disabled
            aria-describedby="soundcloud-create-note"
            className="mt-4 block min-h-11 rounded-lg border border-vx-border px-5 text-sm font-semibold opacity-50"
          >
            {t('app.templates.soundcloud.createSong')}
          </button>
          <p id="soundcloud-create-note" className="mt-2 text-xs text-vx-fg-muted">
            {t('app.templates.soundcloud.createLocked')}
          </p>
        </article>
      ) : null}
    </section>
  );
}

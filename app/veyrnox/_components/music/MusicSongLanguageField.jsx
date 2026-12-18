'use client';

import { useI18n } from '../../../../components/I18nProvider';

/**
 * Song singing-language selector driven solely by the server's song_languages list.
 * Defaults to "Automatic" (no language directive appended). Hidden for instrumental songs.
 */
export function MusicSongLanguageField({ id = 'music-song-language', languages = [], value = 'auto', onChange, disabled = false }) {
  const { t } = useI18n();
  if (!Array.isArray(languages) || languages.length === 0) return null;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-vx-fg-body">
        <span>{t('app.music.suno.songLanguage')}</span>
        <select
          id={id}
          aria-label={t('app.music.suno.songLanguage')}
          value={value || 'auto'}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-11 rounded-xl border border-vx-border-boost bg-vx-base px-3 py-2 text-sm font-medium text-vx-fg focus:border-vx-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-vx-accent disabled:opacity-50"
        >
          <option value="auto">{t('app.music.suno.songLanguageAuto')}</option>
          {languages.map((item) => (
            <option key={item.code} value={item.code}>{item.label}</option>
          ))}
        </select>
      </label>
      <p className="text-xs text-vx-fg-muted">{t('app.music.suno.songLanguageHint')}</p>
    </div>
  );
}

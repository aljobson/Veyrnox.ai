'use client';

import { useI18n } from '../../../../components/I18nProvider';

export function MusicDraftConflict({ custom }) {
  const { t } = useI18n();
  if (!custom.conflict) return null;
  return <div className="flex flex-wrap gap-2"><button type="button" onClick={custom.loadNewer} className="min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold">{t('app.music.suno.useServer')}</button><button type="button" onClick={custom.keepMine} className="min-h-11 rounded-full border border-vx-accent px-4 text-sm font-bold">{t('app.music.suno.keepMine')}</button></div>;
}

import { useI18n } from '../../../../components/I18nProvider';

export function MusicDescribeRestoredNotice({ onStartFresh }) {
  const { t } = useI18n();
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-vx-border bg-vx-base p-3 text-sm text-vx-fg-body">
      <span>{t('app.music.suno.draftRestored')}</span>
      <button type="button" onClick={onStartFresh} className="min-h-11 rounded-full border border-vx-border-boost px-4 text-sm font-bold text-vx-fg hover:border-vx-accent">{t('app.music.suno.startFresh')}</button>
    </div>
  );
}

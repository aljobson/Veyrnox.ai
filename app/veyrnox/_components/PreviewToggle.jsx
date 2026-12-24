'use client';
import { useI18n } from '../../../components/I18nProvider';
import { setPreviewsPaused, usePreviewsPaused } from '../_lib/previewMotion';

export function PreviewToggle({ className = '', label }) {
  const { t } = useI18n();
  const paused = usePreviewsPaused();
  return (
    <button type="button" aria-pressed={paused} data-testid="preview-toggle" onClick={() => setPreviewsPaused(!paused)}
      className={`vx-press rounded-full border border-vx-border px-4 py-2 text-sm font-semibold text-vx-fg-body hover:border-vx-fg-muted aria-pressed:border-vx-fg aria-pressed:bg-vx-fg aria-pressed:text-vx-base pointer-coarse:min-h-11 ${className}`}>
      {label || t('app.templates.pausePreview')}
    </button>
  );
}

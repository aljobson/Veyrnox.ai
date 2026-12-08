'use client';

import { useI18n } from '../../../../components/I18nProvider';
import { ControlPopover } from '../create/ControlPopover';
import { MusicCreateIcon } from './MusicCreateIcon';
import { tOr } from '../../../../lib/i18n/translate.mjs';

const categoryKey = (category) => `musicDiscover.cat.${category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

/** Read-only card for an attached licensed-track template. Only the style direction is used, never the audio. */
export function LicensedTemplateCard({ template, onRemove, disabled = false }) {
  const { t } = useI18n();
  if (!template) return null;
  return (
    <section aria-label={t('musicDiscover.lic.template.eyebrow')} data-testid="licensed-template-card" className="flex items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-xs">
      <MusicCreateIcon name="musicNote" />
      <div className="min-w-0 flex-1"><strong className="block truncate">{template.title}</strong><span className="block">{template.creator} · {template.license}</span></div>
      <ControlPopover icon="question" iconOnly alignEnd label={t('app.music.suno.creditDetails')} closeLabel={t('authGate.close')}>
        <div className="space-y-2 text-sm"><p>{tOr(t, categoryKey(template.category), template.category)}</p><p>{template.creator} · {template.license}</p><p>{t('musicDiscover.lic.credit')} {template.attribution}</p><p>{t('musicDiscover.lic.template.note')}</p></div>
      </ControlPopover>
      <button type="button" onClick={onRemove} disabled={disabled} aria-label={t('musicDiscover.lic.template.removeLabel', { title: template.title })} className="grid h-11 w-11 shrink-0 place-items-center rounded-full disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"><MusicCreateIcon name="close" /></button>
    </section>
  );
}

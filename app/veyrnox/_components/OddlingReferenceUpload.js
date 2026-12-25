'use client';
import { useI18n } from '../../../components/I18nProvider';
import { pluralKey } from '../../../lib/i18n/translate.mjs';

import { Icon } from './Icon';
import { OddlingReferencePreview } from './OddlingReferencePreview';
import { chip, field } from './oddlingStyles';

/** The optional starting photo: one large target while empty, then the pictures, their order and the note that says what to borrow. */
export function OddlingReferenceUpload({ references, max, onAdd, onRemove, onMove, note, onNote }) {
  const { t, locale } = useI18n();
  const canAdd = references.length < max || max === 1;
  return (
    <div data-assistant-target="oddlings.reference" className="space-y-3">
      {canAdd && (
        <label className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl bg-vx-fg/[0.05] px-4 text-center transition-colors hover:bg-vx-fg/[0.09] focus-within:outline-solid focus-within:outline-2 focus-within:outline-vx-accent ${references.length ? 'py-3' : 'py-8'}`}>
          <Icon name="image" size={24} className="mb-1 text-vx-fg-muted" />
          <span className="text-sm font-bold text-vx-fg">{references.length && max === 1 ? t("app.oddlings.replace") : t("app.oddlings.uploadPhoto")}</span>
          <span className="text-xs text-vx-fg-muted">{t("app.oddlings.optionalReference")}</span>
          {max > 1 && <span className="text-xs text-vx-fg-faint">{t(pluralKey(t, locale, 'app.create.sources.maxFiles', max), { count: max })}</span>}
          <input data-testid="oddling-reference-file" type="file" accept="image/*" onChange={onAdd} className="sr-only" />
        </label>
      )}
      {references.length > max && <p role="alert" className="text-xs text-vx-danger">{t(pluralKey(t, locale, 'app.create.sources.overLimit', max), { count: max })}</p>}
      {references.map((item, index) => (
        <div key={`${item.file.lastModified}:${item.file.size}:${index}`}>
          <OddlingReferencePreview file={item.file} alt={t('app.oddlings.referenceAlt', { name: item.name })} />
          <div className="mt-2 flex items-center gap-2">
            <button type="button" onClick={() => onRemove(index)} className={chip(false)}>{t('app.oddlings.removeReference')}</button>
            {index > 0 && <button type="button" className={chip(false)} aria-label={t('app.create.sources.moveEarlier')} onClick={() => onMove(index, index - 1)}><Icon name="arrowUp" size={14} /></button>}
            {index < references.length - 1 && <button type="button" className={chip(false)} aria-label={t('app.create.sources.moveLater')} onClick={() => onMove(index, index + 1)}><Icon name="arrowDown" size={14} /></button>}
          </div>
        </div>
      ))}
      {references.length > 0 && <input value={note} onChange={(event) => onNote(event.target.value)} maxLength={180} aria-label={t("app.oddlings.moodboard")} className={field} placeholder={t("app.oddlings.referencePlaceholder")} />}
    </div>
  );
}

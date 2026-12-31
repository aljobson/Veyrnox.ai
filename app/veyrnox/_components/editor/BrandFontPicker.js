'use client';
import { useId, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { Icon } from '../Icon';
import { BRAND_FONTS } from '../../_lib/editorTextStyle.mjs';

/** One drop-down for the kit's fonts: closed it shows the fonts in use, open it lists every system font. */
export function BrandFontPicker({ fonts, onChange }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const title = t('app.editor.brand.fonts');
  // No choice saved yet: the kit writes with the first font, as on the phone.
  const shown = fonts.length ? fonts : [BRAND_FONTS[0]], current = shown.join(', ');
  return <div className="space-y-1" onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); } }}>
    <p className="text-xs font-bold">{title}</p>
    <button type="button" data-testid="brand-fonts" aria-label={`${title}: ${current}`} aria-expanded={open} aria-controls={listId} onClick={() => setOpen(value => !value)}
      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-vx-border bg-vx-base px-3 py-2 text-start text-xs focus-visible:outline focus-visible:outline-vx-accent">
      <span className="min-w-0 truncate" style={shown.length === 1 ? { fontFamily: shown[0] } : undefined}>{current}</span>
      <Icon name="chevronDown" size={20} className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
    </button>
    <div id={listId} hidden={!open} role="group" aria-label={title} className="rounded-xl border border-vx-border bg-vx-base p-2">
      {open && BRAND_FONTS.map(font => <label key={font} className="flex min-h-11 items-center gap-2 px-1 text-xs" style={{ fontFamily: font }}>
        <input type="checkbox" aria-label={t('app.editor.brand.font', { name: font })} checked={fonts.includes(font)} onChange={event => onChange(event.target.checked ? [...fonts, font] : fonts.filter(name => name !== font))} />{font}
      </label>)}
    </div>
  </div>;
}

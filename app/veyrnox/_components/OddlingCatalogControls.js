'use client';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { useI18n } from '../../../components/I18nProvider';


import { characterOptionLabel } from '../_lib/characterOptions';
import { CATEGORY_ICONS, SLIDER_SCALES, SWATCHES, sliderPosition, sliderValue, tileFocus, tileKind } from '../_lib/oddlingCatalog';
import { pictureTileSrc } from '../_lib/oddlingPictureTiles';
import { LiveSlider } from './LiveSlider';
import { OddlingMannequin } from './OddlingMannequin';

const legend = 'text-xs font-semibold text-vx-fg-muted';
// Tiles are white in both themes, like the pictures on them, so their text and icons use fixed dark and light inks.
const tileBase = 'group relative aspect-square min-w-0 overflow-hidden rounded-xl bg-white text-center ring-2 transition-shadow focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent';
const tileTone = (on) => (on ? 'ring-vx-accent' : 'ring-transparent hover:ring-vx-fg/40');
const tileLabel = 'absolute inset-x-0 bottom-0 line-clamp-2 bg-linear-to-t from-black/85 via-black/60 to-transparent px-1 pb-1 pt-4 text-[10px] font-bold leading-tight text-white transition-opacity';

/** Colour groups: a swatch per option, plus Any. */
export function SwatchGroup({ group, value, onChange }) {
  const { t } = useI18n();
  const groupLabel = tOr(t, `app.data.character.${group.id}`, group.label);
  const table = SWATCHES[group.id];
  return (
    <fieldset className="space-y-2">
      <legend className={legend}>{groupLabel}<span className="ms-2 normal-case tracking-normal text-vx-fg">{value ? characterOptionLabel(group.id, value) : t("app.create.character.any")}</span></legend>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onChange(group.id, '')} aria-pressed={!value} aria-label={t('app.oddlings.catalog.anyLabel', { label: groupLabel })}
          className={`grid h-9 w-9 place-items-center rounded-full border font-vx-mono text-[9px] font-bold ${!value ? 'border-vx-accent text-vx-accent' : 'border-vx-border text-vx-fg-muted'}`}>{t("app.create.character.any")}</button>
        {group.options.map(([name]) => (
          <button key={name} type="button" onClick={() => onChange(group.id, name)} aria-pressed={value === name} aria-label={`${groupLabel}: ${characterOptionLabel(group.id, name)}`} title={characterOptionLabel(group.id, name)}
            className={`h-9 w-9 rounded-full border-2 ${value === name ? 'border-vx-accent ring-2 ring-vx-accent/40' : 'border-vx-border'}`} style={{ background: table[name]?.swatch }} />
        ))}
      </div>
    </fieldset>
  );
}

/** Ordered groups: one slider. Position 0 is Any. */
export function SliderGroup({ group, picks, onChange }) {
  const { t } = useI18n();
  const groupLabel = tOr(t, `app.data.character.${group.id}`, group.label);
  const scale = SLIDER_SCALES[group.id];
  const position = sliderPosition(group.id, picks);
  const shown = at => at > 0 ? characterOptionLabel(group.id, sliderValue(group.id, at)) : t("app.create.character.any");
  return (
    <div>
      <LiveSlider id={`catalog-${group.id}`} label={groupLabel} min={0} max={scale.length} value={position} formatValue={shown} resetValue={0} onChange={at => onChange(group.id, sliderValue(group.id, at))} />
      <div className="flex justify-between gap-2 text-xs text-vx-fg-muted" aria-hidden="true"><span>{shown(0)}</span><span>{shown(1)}</span><span>{shown(scale.length)}</span></div>
    </div>
  );
}

/** Everything else: a grid of picture tiles. Pressing the chosen tile again clears it. An option without a picture is drawn on the figure, or shows an icon with its name. */
export function TileGroup({ group, picks, value, onChange, categoryId, hideLegend = false }) {
  const { t } = useI18n();
  const groupLabel = tOr(t, `app.data.character.${group.id}`, group.label);
  const drawn = tileKind(group.id) === 'mannequin';
  const focus = tileFocus(group.id);
  const icon = CATEGORY_ICONS[categoryId];
  return (
    <fieldset className="space-y-2">
      <legend className={hideLegend ? 'sr-only' : legend}>{groupLabel}<span className="ms-2 normal-case tracking-normal text-vx-fg">{value ? characterOptionLabel(group.id, value) : t("app.create.character.any")}</span></legend>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-2">
        {group.options.map(([name]) => {
          const on = value === name;
          const picture = pictureTileSrc(group.id, name);
          const label = characterOptionLabel(group.id, name);
          return (
            <button key={name} type="button" title={label} onClick={() => onChange(group.id, on ? '' : name)} aria-pressed={on}
              className={`${tileBase} ${tileTone(on)}`}>
              {picture
                ? <img src={picture} alt="" width={256} height={256} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                : drawn
                ? <OddlingMannequin picks={{ ...picks, [group.id]: name }} focus={focus} />
                : <span className="grid h-full w-full place-items-center pb-5 text-neutral-500" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg></span>}
              {/* A picture speaks for itself: its name shows when chosen, pointed at or focused, and always on a touch screen. */}
              <span data-quiet={!on && !!picture} className={`${tileLabel} data-[quiet=true]:opacity-0 group-hover:!opacity-100 group-focus-visible:!opacity-100 pointer-coarse:!opacity-100`}>{label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

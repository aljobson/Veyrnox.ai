'use client';
import { useI18n } from '../../../components/I18nProvider';

import { localeTag } from '../../../lib/i18n/locales.mjs';
import { pluralKey, tOr } from '../../../lib/i18n/translate.mjs';
import { useState } from 'react';
import { CATALOG_CATEGORIES, CATEGORY_ICONS, categoryGroups, categoryProgress, controlKind } from '../_lib/oddlingCatalog';
import { offeredGroup } from '../_lib/characterChildren';
import { characterOptionLabel } from '../_lib/characterOptions';
import { OddlingSection } from './OddlingSection';
import { SliderGroup, SwatchGroup, TileGroup } from './OddlingCatalogControls';

// Character type leads the list as a section of its own, open on arrival; the "Who" section below leaves it out.
const LEAD_GROUP_ID = 'character_type';
const LEAD_SECTION = { id: LEAD_GROUP_ID, iconId: 'head', groupIds: [LEAD_GROUP_ID] };
const SECTIONS = [
  LEAD_SECTION,
  ...CATALOG_CATEGORIES.map((category) => ({ ...category, iconId: category.id, groupIds: category.groupIds.filter((id) => id !== LEAD_GROUP_ID) })),
];

const SectionIcon = ({ id }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={CATEGORY_ICONS[id]} /></svg>
);

function TraitControl({ group, picks, onPick, sectionId, soleGroup }) {
  const kind = controlKind(group.id);
  if (kind === 'swatch') return <SwatchGroup group={group} value={picks?.[group.id]} onChange={onPick} />;
  if (kind === 'slider') return <SliderGroup group={group} picks={picks} onChange={onPick} />;
  return <TileGroup group={group} value={picks?.[group.id]} onChange={onPick} categoryId={sectionId} hideLegend={soleGroup} />;
}

/** The character choices as folding sections of picture tiles, swatches and sliders. They edit the same `picks` that prompts, saved passports and the Create handoff read. */
export function OddlingCatalog({ picks, onPick, onOpen }) {
  const { t, locale } = useI18n();
  const [openIds, setOpenIds] = useState([LEAD_GROUP_ID]);
  const number = (value) => locale === 'en' ? String(value) : new Intl.NumberFormat(localeTag(locale)).format(value);
  const toggle = (id) => { if (!openIds.includes(id)) onOpen?.(id); setOpenIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]); };

  return (
    <div data-assistant-target="oddlings.doll-lab" role="group" aria-label={t("app.oddlings.catalog.title")} className="min-w-0 space-y-2">
      {SECTIONS.map((section) => {
        const groups = categoryGroups(section).map((group) => offeredGroup(group, picks)).filter(Boolean);
        if (!groups.length) return null;
        const soleGroup = section.groupIds.length === 1 ? groups[0] : null;
        const { picked } = categoryProgress(section, picks);
        const title = section.id === LEAD_GROUP_ID
          ? tOr(t, `app.data.character.${soleGroup.id}`, soleGroup.label)
          : tOr(t, `app.data.oddlingLabel.${section.id}`, section.label);
        const summary = !picked ? '' : soleGroup
          ? characterOptionLabel(soleGroup.id, picks[soleGroup.id])
          : t(pluralKey(t, locale, 'app.oddlings.catalog.chosen', picked), { count: number(picked) });
        return (
          <OddlingSection key={section.id} icon={<SectionIcon id={section.iconId} />} title={title} summary={summary}
            open={openIds.includes(section.id)} onToggle={() => toggle(section.id)}
            {...(section.id === LEAD_GROUP_ID ? { 'data-assistant-target': 'oddlings.character-type' } : {})}>
            {groups.map((group) => <TraitControl key={group.id} group={group} picks={picks} onPick={onPick} sectionId={section.iconId} soleGroup={!!soleGroup} />)}
          </OddlingSection>
        );
      })}
    </div>
  );
}

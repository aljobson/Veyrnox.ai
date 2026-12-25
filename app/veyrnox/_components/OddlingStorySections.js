'use client';
import { useI18n } from '../../../components/I18nProvider';
import { localeTag } from '../../../lib/i18n/locales.mjs';

import { useState } from 'react';
import { Icon } from './Icon';
import { OddlingSection } from './OddlingSection';
import { PromptBox } from './PromptBox';
import { chip, field, fieldLabel } from './oddlingStyles';
import { ODDLING_SHOWS, ODDLING_TONES } from '../_lib/character';
import { ODDLING_SCENES } from '../_lib/oddlingStudio';

const SCENE_SHORTCUTS = 3;

/** Who the character is off the picture (name, voice, show, canon) and the scene they first appear in. */
export function OddlingStorySections({ mode, picks, onPick, scene, onScene }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState({ story: false, scene: false });
  const sceneTitle = mode === 'motion' ? t("app.oddlings.portraitScene") : t("app.oddlings.firstScene");
  const toggle = (id) => setOpen((current) => ({ ...current, [id]: !current[id] }));
  const number = (value) => locale === 'en' ? value : Number(value).toLocaleString(localeTag(locale));
  return (
    <>
      <OddlingSection icon={<Icon name="smiley" size={18} />} title={t("app.oddlings.story")} summary={picks.oddling_name || ''} open={open.story} onToggle={() => toggle('story')}>
        <label className="block">
          <span className={fieldLabel}>{t("app.oddlings.name")}</span>
          <input value={picks.oddling_name || ''} onChange={(event) => onPick('oddling_name', event.target.value)} maxLength={40} className={field} />
        </label>
        <label className="block">
          <span className={fieldLabel}>{t("app.oddlings.voice")}</span>
          <select value={picks.oddling_voice || ''} onChange={(event) => onPick('oddling_voice', event.target.value)} className={field}>
            <option value="">{t("app.oddlings.choose")}</option>
            {ODDLING_TONES.map(([label]) => <option key={label}>{label}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={fieldLabel}>{t("app.oddlings.followReason")}</span>
          <input value={picks.oddling_obsession || ''} onChange={(event) => onPick('oddling_obsession', event.target.value)} maxLength={140} className={field} />
        </label>
        <label className="block">
          <span className={fieldLabel}>{t("app.oddlings.show")}</span>
          <select value={picks.oddling_show || ''} onChange={(event) => onPick('oddling_show', event.target.value)} className={field}>
            <option value="">{t("app.oddlings.chooseFormat")}</option>
            {ODDLING_SHOWS.map(([label]) => <option key={label}>{label}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={fieldLabel}>{t("app.oddlings.canon")}</span>
          <textarea value={picks.oddling_rule || ''} onChange={(event) => onPick('oddling_rule', event.target.value)} maxLength={160} rows={2} className={`${field} resize-none`} />
        </label>
      </OddlingSection>
      <OddlingSection icon={<Icon name="filmSlate" size={18} />} title={sceneTitle} open={open.scene} onToggle={() => toggle('scene')}>
        <PromptBox enhance aria-label={sceneTitle} value={scene} onChange={(event) => onScene(event.target.value)} maxLength={300} rows={3} className="" />
        <div className="flex flex-wrap gap-1.5">
          {ODDLING_SCENES.slice(0, SCENE_SHORTCUTS).map((item, index) => <button key={item} type="button" onClick={() => onScene(item)} className={chip(scene === item)}>{t('app.oddlings.scene', { count: number(index + 1) })}</button>)}
        </div>
      </OddlingSection>
    </>
  );
}

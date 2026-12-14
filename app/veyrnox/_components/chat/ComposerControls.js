'use client';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { pluralKey } from '../../../../lib/i18n/translate.mjs';
import { AGENT_MODES, optionsForReplyMode, REPLY_MODES, replyMode } from '../../_lib/chatComposer';
import { COMPOSER_KINDS } from '../../_lib/chatMedia';
import { AGENT_COMPOSER_SKILLS, MAX_SELECTED_SKILLS, skillById } from '../../_lib/studioSkills';
import { Icon } from '../Icon';
import { StudioSkillIcon } from './StudioSkillIcon';


const control = 'relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-vx-border bg-vx-base px-3 text-xs font-semibold text-vx-fg-muted transition-colors hover:border-vx-accent hover:text-vx-fg focus-within:border-vx-accent focus-within:outline-solid focus-within:outline-2 focus-within:outline-vx-accent disabled:opacity-50';

function Chevron() {
  return <svg viewBox="0 0 12 12" width="12" height="12" className="shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>;
}

function ModelIcon() {
  return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="2" /><path d="M5 1.5v2M11 1.5v2M5 6.5h.01M11 6.5h.01M5.5 10h5" /></svg>;
}

function ModeIcon() {
  return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M8 1.5 9.4 6.6 14.5 8l-5.1 1.4L8 14.5 6.6 9.4 1.5 8l5.1-1.4L8 1.5Z" /></svg>;
}

function WebIcon() {
  return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="M2.5 8h11M8 2c1.7 1.6 2.5 3.6 2.5 6S9.7 12.4 8 14C6.3 12.4 5.5 10.4 5.5 8S6.3 3.6 8 2Z" /></svg>;
}

function LibraryIcon() {
  return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2" /><circle cx="5.25" cy="5.75" r="1" /><path d="m3.5 11 3-3 2.2 2.1 1.5-1.5 2.3 2.4" /></svg>;
}

const composerKinds = [
  { id: COMPOSER_KINDS.CHAT, labelKey: 'app.chat.controls.chat', icon: 'chat' },
  { id: COMPOSER_KINDS.IMAGE, labelKey: 'home.models.image', icon: 'image' },
  { id: COMPOSER_KINDS.VIDEO, labelKey: 'app.library.kind.video', icon: 'video' },
  { id: COMPOSER_KINDS.AUDIO, labelKey: 'app.library.kind.audio', icon: 'music' },
];

const agentModeOptions = [
  { id: AGENT_MODES.AUTO, labelKey: 'app.chat.agent.auto', descriptionKey: 'app.chat.agent.autoDescription', icon: 'sparkle' },
  { id: AGENT_MODES.CONFIRM, labelKey: 'app.chat.agent.confirm', descriptionKey: 'app.chat.agent.confirmDescription', icon: 'lock' },
];

export function ComposerTypeTabs({ value, onChange, disabled = false }) {
  const { t } = useI18n();
  return (
    <div className="scrollbar-none flex gap-1 overflow-x-auto border-b border-vx-border px-3 py-2" role="tablist" aria-label={t("app.chat.controls.type")}>
      {composerKinds.map((item) => (
        <button key={item.id} type="button" role="tab" aria-selected={value === item.id} disabled={disabled && value !== item.id}
          onClick={() => onChange(item.id)}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-transparent px-3 text-xs font-semibold text-vx-fg-muted transition-colors hover:text-vx-fg aria-selected:border-vx-accent aria-selected:bg-vx-accent/[0.08] aria-selected:text-vx-accent disabled:opacity-40">
          <Icon name={item.icon} size={14} />{t(item.labelKey)}
        </button>
      ))}
    </div>
  );
}

function SelectControl({ label, ariaLabel, value, disabled, onChange, children, icon }) {
  return (
    <label className={`${control} ${disabled ? 'opacity-50' : ''}`}>
      {icon}
      <span className="max-w-36 truncate text-vx-fg">{label}</span>
      <Chevron />
      <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}
        className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed">
        {children}
      </select>
    </label>
  );
}

export function ComposerControls({ models, model, offer, opts, busy, onSelectModel, onOpts, onLibrary, libraryDisabled, onSettings, settingsOpen = false, compact = false }) {
  const { t, locale } = useI18n();
  const number = value => locale === 'en' ? String(value) : new Intl.NumberFormat(localeTag(locale)).format(value);
  const credits = count => t(pluralKey(t, locale, 'app.chat.settings.credits', count), {count:number(count)});
  const mode = replyMode(opts);
  const modeLabel = mode === REPLY_MODES.RESEARCH ? t("app.chat.settings.research") : mode === REPLY_MODES.THINKING ? t('app.chat.settings.thinking') : t('app.chat.controls.standard');

  return (
    <div className={compact ? 'scrollbar-none flex min-w-0 flex-1 gap-1.5 overflow-x-auto' : 'scrollbar-none flex gap-1.5 overflow-x-auto border-b border-vx-border px-3 py-2'} role="group" aria-label={t("app.chat.controls.setup")}>
      <SelectControl label={model.name} ariaLabel={t("app.chat.controls.model")} value={model.id} disabled={busy} onChange={onSelectModel} icon={<ModelIcon />}>
        {models.map((item) => <option key={item.id} value={item.id}>{item.name} · {credits(item.credits_per_reply)}</option>)}
      </SelectControl>

      {(offer.thinking || offer.research) && (
        <SelectControl label={modeLabel} ariaLabel={t("app.chat.controls.mode")} value={mode} disabled={busy} onChange={(next) => onOpts(optionsForReplyMode(next, opts))} icon={<ModeIcon />}>
          <option value={REPLY_MODES.STANDARD}>{t("app.chat.controls.standard")}</option>
          {offer.thinking && <option value={REPLY_MODES.THINKING}>{t("app.chat.settings.thinking")} · +{credits(offer.thinking.extra_credits)}</option>}
          {offer.research && <option value={REPLY_MODES.RESEARCH}>{t("app.chat.settings.research")} · +{credits(offer.research.extra_credits)}</option>}
        </SelectControl>
      )}

      {offer.web && (
        <button type="button" aria-pressed={opts.web && !opts.research} disabled={busy || opts.research}
          onClick={() => onOpts({ ...opts, web: !opts.web, research: false })}
          className={`${control} aria-pressed:border-vx-accent aria-pressed:bg-vx-accent/[0.08] aria-pressed:text-vx-accent`}>
          <WebIcon />{' '}{t("app.chat.controls.web")}{' '}<span className="font-vx-mono text-[10px] text-vx-money">+{number(offer.web.extra_credits)}</span>
        </button>
      )}

      {offer.images && (
        <button type="button" onClick={onLibrary} disabled={busy || libraryDisabled} className={control}
          title={libraryDisabled ? t("app.chat.controls.imageLimit") : t("app.chat.controls.useImage")}>
          <LibraryIcon />{' '}{t("label.Library")}</button>
      )}

      {onSettings && (
        <button type="button" data-assistant-target="chat.settings" aria-expanded={settingsOpen} onClick={onSettings} className={`${control} before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-['']`}>
          {t("app.chat.settings")}
        </button>
      )}
    </div>
  );
}

export function AgentComposerBar({ agentMode, onAgentMode, skillIds, onSkill, skillsDisabled = false, onSubject, subjectDisabled, busy, canSend, onSend, onStop, stopping, checking, sendLabel }) {
  const { t } = useI18n();
  const [modeOpen, setModeOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const selected = skillIds.map(skillById).filter(Boolean);
  const skillLabel = selected.length === 0
    ? t('app.chat.agent.skill')
    : selected.length === 1
      ? selected[0].name
      : t('app.chat.agent.skillCount', { count: selected.length });
  const chooseMode = (nextMode) => {
    onAgentMode(nextMode);
    setModeOpen(false);
  };
  return (
    // On a phone the two labels give way, so Send or Stop always fits (Send is never below 48 px), and both menus span the row.
    <div className="relative flex min-w-0 items-center gap-1.5 border-t border-vx-border/60 px-3 pb-3 pt-2 sm:gap-2">
      <div className="min-w-11 sm:relative sm:shrink-0">
        <button type="button" aria-label={t('app.chat.agent.executionMode')} aria-expanded={modeOpen} aria-haspopup="menu" disabled={busy}
          onClick={() => { setModeOpen((open) => !open); setSkillsOpen(false); }}
          className="vx-press inline-flex min-h-11 min-w-11 max-w-full items-center justify-center gap-1.5 rounded-full border border-vx-accent/45 bg-vx-accent/[0.07] px-3 text-xs font-bold text-vx-fg hover:border-vx-accent disabled:opacity-50">
          <Icon name="sparkle" size={15} className="hidden shrink-0 sm:block" />
          <span className="hidden text-vx-fg-muted sm:inline">{t('app.chat.agent.mode')} ·</span>
          <span className="truncate text-vx-accent">{agentMode === AGENT_MODES.CONFIRM ? t('app.chat.agent.confirm') : t('app.chat.agent.auto')}</span>
          <Chevron />
        </button>
        {modeOpen && (
          <div role="menu" aria-label={t('app.chat.agent.executionMode')} className="absolute bottom-[calc(100%+0.5rem)] inset-x-3 z-30 rounded-2xl border border-vx-border bg-vx-panel-raised p-2 shadow-[0_20px_60px_rgb(0_0_0/0.38)] sm:inset-x-auto sm:start-0 sm:w-[22rem]">
            <p className="border-b border-vx-border px-2 pb-2 pt-1 text-xs font-bold text-vx-fg-muted">{t('app.chat.agent.executionMode')}</p>
            {agentModeOptions.map((mode) => {
              const active = agentMode === mode.id;
              const label = t(mode.labelKey);
              return <button key={mode.id} type="button" role="menuitemradio" aria-checked={active} onClick={() => chooseMode(mode.id)}
                className="mt-1 flex min-h-20 w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-start hover:bg-vx-panel aria-checked:border-vx-accent/55 aria-checked:bg-vx-accent/[0.09]">
                <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-vx-base text-vx-accent"><Icon name={mode.icon} size={18} /></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-vx-fg">{t('app.chat.agent.modeTitle', { mode: label })}</span><span className="mt-0.5 block text-xs leading-5 text-vx-fg-muted">{t(mode.descriptionKey).replace(/^[^—]+—\s*/, '')}</span></span>
                {active && <Icon name="check" size={18} className="text-vx-accent" />}
              </button>;
            })}
          </div>
        )}
      </div>

      <div className="min-w-11 sm:relative sm:shrink-0">
        <button type="button" aria-expanded={skillsOpen} aria-haspopup="menu" disabled={busy || skillsDisabled} onClick={() => { setSkillsOpen((open) => !open); setModeOpen(false); }}
          className="vx-press inline-flex min-h-11 min-w-11 max-w-full items-center justify-center gap-1.5 rounded-full border border-vx-border bg-vx-base px-3 text-xs font-bold text-vx-fg hover:border-vx-accent disabled:opacity-50 sm:max-w-44">
          <Icon name="sparkle" size={15} className="hidden shrink-0 sm:block" /><span className="truncate">{skillLabel}</span>
        </button>
        {skillsOpen && (
          <div className="absolute bottom-[calc(100%+0.5rem)] inset-x-3 z-30 overflow-hidden rounded-2xl border border-vx-border bg-vx-panel-raised shadow-[0_20px_60px_rgb(0_0_0/0.38)] sm:inset-x-auto sm:start-0 sm:w-[23rem]">
            <div className="border-b border-vx-border px-4 py-3">
              <p className="font-vx-mono text-[9px] font-bold tracking-[0.13em] text-vx-accent">{t('app.chat.agent.usableSkills')}</p>
              <p className="mt-1 text-xs text-vx-fg-muted">{t('app.chat.agent.skillsHelp', { count: MAX_SELECTED_SKILLS })}</p>
            </div>
            <ul className="max-h-72 overflow-y-auto p-2">
              {AGENT_COMPOSER_SKILLS.map((skill) => {
                const active = skillIds.includes(skill.id);
                return <li key={skill.id}>
                  <button type="button" aria-pressed={active} disabled={!active && skillIds.length >= MAX_SELECTED_SKILLS}
                    onClick={() => onSkill(skill.id)}
                    className="flex min-h-14 w-full items-start gap-3 rounded-xl px-3 py-2 text-start hover:bg-vx-panel aria-pressed:bg-vx-accent/[0.09] disabled:opacity-40">
                    <StudioSkillIcon skillId={skill.id} size="chip" />
                    <span className="min-w-0"><span className="block text-sm font-bold text-vx-fg">{skill.name}</span><span className="mt-0.5 block truncate text-xs text-vx-fg-muted">{t(`app.chat.skill.${skill.id}.blurb`)}</span></span>
                  </button>
                </li>;
              })}
            </ul>
          </div>
        )}
      </div>

      <button type="button" aria-label={t('app.chat.agent.addSubject')} title={t('app.chat.agent.addSubject')} disabled={busy || subjectDisabled} onClick={onSubject}
        className="vx-press grid size-11 shrink-0 place-items-center rounded-full border border-vx-border bg-vx-base text-base font-extrabold text-vx-accent hover:border-vx-accent disabled:opacity-40">@</button>
      {busy
        ? <button type="button" onClick={onStop} disabled={stopping || checking} className="vx-press ms-auto min-h-11 min-w-11 shrink-0 rounded-full border border-vx-border px-3 text-xs font-semibold disabled:opacity-50 sm:px-4 sm:text-sm">{stopping ? t('app.chat.workspace.stopping') : checking ? t('app.chat.workspace.checking') : t('app.chat.workspace.stop')}</button>
        : <button type="button" onClick={onSend} disabled={!canSend} aria-label={sendLabel} title={sendLabel}
          className="vx-press ms-auto grid size-12 shrink-0 place-items-center rounded-full bg-vx-accent text-vx-accent-ink hover:bg-vx-accent-hover disabled:opacity-35">
          <svg viewBox="0 0 20 20" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 15V4M5.5 8.5 10 4l4.5 4.5" /></svg>
        </button>}
    </div>
  );
}

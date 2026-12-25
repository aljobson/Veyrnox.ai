'use client';
import { helperCopy } from '../../../../lib/i18n/helperCopy.mjs';
import { promptPlaceholderDiagnostic as promptPlaceholder } from '../../_lib/promptBox';
import { PromptBox } from '../../_components/create/PromptBox';
import { PromptCount } from '../../_components/PromptCount';
import { CreatePromptFooter } from './CreatePromptFooter';
import { TemplatePromptReady } from '../../_components/TemplatePromptReady';
import { SpeechSongNudge } from '../../_components/SpeechSongNudge';
import { CreateSources } from './CreateSources';
import { CreateFileNotice } from './CreateFileNotice';
import { CreateChips } from './CreateChips';
import { CreateKindTabs } from './CreateKindTabs';
import { CreateStatus } from './CreateStatus';
import { MotionSettingsPicker } from './MotionSettingsPicker';
import { CreateAction } from './CreateAction';
import { CreateNotices } from './CreateNotices';
import { createInputBlockers, inputsRefused } from '../../_lib/createReadiness';
import { pluralKey } from '../../../../lib/i18n/translate.mjs';

export function CreateForm({
    prompt, setPrompt, hydrated, isShort, t, locale, model, preparedPromptLength, promptLimit, promptTooLong, state, promptDisplay, oddlingTransfer, oneBox = false
}) {
  const inputBlockers = createInputBlockers(state) || [];
  // Files the model cannot take are counted here and explained once, in the file notice with its Remove and Switch buttons.
  const listed = inputBlockers.filter(blocker => blocker.id !== 'source-left-out');
  // Both layouts hold these same parts, so neither can lose a control the other has.
  const brief = <PromptBox data-assistant-target="create.prompt" inset={oneBox} value={prompt} onChange={(e) => setPrompt(e.target.value)} readOnly={!hydrated} aria-busy={!hydrated} data-client-ready={hydrated ? 'true' : 'false'}
      aria-label={isShort ? t("app.create.topic") : t("mobile.prompt")} placeholder={helperCopy(t, locale, promptPlaceholder(model))}
      aria-describedby="create-prompt-count" aria-invalid={promptTooLong}
      counter={<PromptCount id="create-prompt-count" t={t} locale={locale} used={preparedPromptLength} max={promptLimit} />} footer={<CreatePromptFooter {...state} />}
      replacement={promptDisplay.hidden ? <TemplatePromptReady assistantTarget="create.prompt" ready={hydrated} onEdit={promptDisplay.reveal} status={promptDisplay.status} /> : null}>
      <SpeechSongNudge model={model} prompt={prompt} className="px-4 pb-2" />
    </PromptBox>;
  const workflow = <MotionSettingsPicker onExample={setPrompt} key={state.accountEpoch} state={state} />;
  const files = <><CreateSources {...state} /><CreateFileNotice {...state} /></>;
  const chips = <CreateChips {...state} state={state} />;
  const action = <CreateAction {...state} />;
  const readiness = !inputsRefused(state) && <section aria-label={t('app.create.readiness.aria')} className="rounded-xl border border-vx-border bg-vx-panel px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-xs font-semibold text-vx-fg-body">
          {inputBlockers.length ? t(pluralKey(t, locale, 'app.create.readiness.pending', inputBlockers.length), { count: inputBlockers.length }) : t('app.create.readiness.ready')}
        </strong>
        <span className="text-xs text-vx-fg-muted">{t(inputBlockers.length ? 'app.create.readiness.pendingHelp' : 'app.create.readiness.readyHelp')}</span>
      </div>
      {listed.length ? <ul className="mt-2 grid gap-1 text-xs text-vx-fg-muted sm:grid-cols-2">
        {listed.map((blocker) => <li key={blocker.id}>• {t(blocker.key, blocker.vars?.inputKey ? { input: t(blocker.vars.inputKey) } : blocker.vars)}</li>)}
      </ul> : null}
    </section>;
  if (oneBox) return <div className="space-y-4">
    <div className="vx-prompt-ring" data-testid="create-one-box"><div className="space-y-3 rounded-2xl border border-vx-border bg-vx-panel p-3 sm:p-4">
      {workflow}
      {brief}
      {files}
      {!oddlingTransfer && <CreateKindTabs {...state} />}
      {chips}
      {action}
    </div></div>
    <CreateStatus {...state} />
    {inputBlockers.length > 0 && readiness}
    <CreateNotices {...state} />
  </div>;
  return <div className="space-y-3">
    {workflow}
    {brief}
    {files}
    {chips}
    <CreateStatus {...state} />
    {readiness}
    {action}
    <CreateNotices {...state} />
  </div>;
}

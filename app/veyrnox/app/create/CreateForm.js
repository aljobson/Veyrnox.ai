'use client';
import { helperCopy } from '../../../../lib/i18n/helperCopy.mjs';
import { promptPlaceholderDiagnostic as promptPlaceholder } from '../../_lib/promptBox';
import { PromptBox } from '../../_components/create/PromptBox';
import { CreatePromptFooter } from './CreatePromptFooter';
import { TemplatePromptReady } from '../../_components/TemplatePromptReady';
import { SpeechSongNudge } from '../../_components/SpeechSongNudge';
import { CreateSources } from './CreateSources';
import { CreateChips } from './CreateChips';
import { CreateStatus } from './CreateStatus';
import { CreateAction } from './CreateAction';
import { CreateNotices } from './CreateNotices';
import { createInputBlockers } from '../../_lib/createReadiness';

export function CreateForm({
    prompt, setPrompt, hydrated, isShort, t, locale, model, preparedPromptLength, promptLimit, state, promptDisplay
}) {
  const inputBlockers = createInputBlockers(state);
  return (<>
  <div className="space-y-3">
    <PromptBox data-assistant-target="create.prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} readOnly={!hydrated} aria-busy={!hydrated} data-client-ready={hydrated ? 'true' : 'false'}
      aria-label={isShort ? t("app.create.topic") : t("mobile.prompt")} placeholder={helperCopy(t, locale, promptPlaceholder(model))}
      count={preparedPromptLength} max={promptLimit} footer={<CreatePromptFooter {...state} />}
      replacement={promptDisplay.hidden ? <TemplatePromptReady assistantTarget="create.prompt" ready={hydrated} onEdit={promptDisplay.reveal} status={promptDisplay.status} /> : null}>
      <SpeechSongNudge model={model} prompt={prompt} className="px-4 pb-2" />
    </PromptBox>
    <CreateSources {...state} />
    <CreateChips {...state} state={state} />
    <CreateStatus {...state} />
    <section aria-label="Input readiness" className="rounded-xl border border-vx-border bg-vx-panel px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="font-vx-mono text-[10px] uppercase tracking-[0.1em] text-vx-fg-body">
          {inputBlockers.length ? `${inputBlockers.length} ${inputBlockers.length === 1 ? 'STEP' : 'STEPS'} BEFORE PRICE REVIEW` : 'INPUTS READY'}
        </strong>
        <span className="text-xs text-vx-fg-muted">{inputBlockers.length ? 'Complete these in the form above.' : 'Review the exact credit price below.'}</span>
      </div>
      {inputBlockers.length ? <ul className="mt-2 grid gap-1 text-xs text-vx-fg-muted sm:grid-cols-2">
        {inputBlockers.map((blocker) => <li key={blocker.id}>• {blocker.label}</li>)}
      </ul> : null}
    </section>
    <CreateAction {...state} />
    <CreateNotices {...state} />
  </div></>);
}

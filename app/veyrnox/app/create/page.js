'use client';
import styles from '../../_components/StudioFrame.module.css';
import { useCreateState } from './useCreateState';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { SwapCreateEntry } from '../../_components/SwapCreateEntry.js';
import { Suspense } from 'react';
import { SwapSceneEntry } from '../../_components/SwapSceneEntry';
import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { SmartCutShapeSession } from '../../_components/SmartCutShapeHint';
import { TemplateOpening } from '../../_components/TemplateOpening';
import DraftChoiceDialog from '../../_components/DraftChoiceDialog';
import { CreateShell } from '../../_components/create/CreateShell';
import { CreateGoalPicker } from '../../_components/CreateGoalPicker';
import { useOneCreateBox } from '../../_components/OneCreateBoxFlag';
import { CreateForm } from './CreateForm';
import { CreateResults } from './CreateResults';
import { CreateJourneyRail } from '../../_components/CreateJourneyRail';
import { createJourneyStages } from '../../_lib/createJourney';
import { createInputBlockers } from '../../_lib/createReadiness';

export default function CreateStudioEntry() {
  return <SwapCreateEntry><CreateStudio /></SwapCreateEntry>;
}

function CreateStudio() {

  const state = useCreateState();
  const oneBox = useOneCreateBox();
  const { swap, swapId, model, accountEpoch, setSwap, balance, catalogLoading, t, locale, openingTemplate, draftRecovery, goal, pickGoal, oddlingTransfer } = state;
  const inputBlockers = createInputBlockers(state);
  const journeyStages = createJourneyStages({ ...state, inputBlockers });
  const swapEntry = <Suspense fallback={null}><SwapSceneEntry onChange={setSwap} accountEpoch={accountEpoch} /></Suspense>;
  if (swapId !== null && (swap.loading || !swap.scene || !model)) return <div className={styles.frame}>{swapEntry}<AppNav balance={balance} active="create" /><Main><p role="status">{swap.loading || catalogLoading ? t('app.create.openingTemplate') : t('app.chat.error.model_not_found')}</p></Main></div>;
  return <SmartCutShapeSession key={accountEpoch}><div className={styles.frame}>
    {swapEntry}
    {openingTemplate && <TemplateOpening name={openingTemplate.name} />}
    <AppNav balance={balance} hideBalance active="create" />
    <DraftChoiceDialog choice={draftRecovery.choice} />
    <CreateShell title={t('label.Create')} subtitle={swap.scene?.name} balance={balance} locale={localeTag(locale, 'en-US')} balanceLabel={t('app.nav.balance', { count: balance == null ? '—' : balance.toLocaleString(localeTag(locale, 'en-US')) })}
      inert={draftRecovery.restoring} aria-busy={draftRecovery.restoring}
      stacked={oneBox} progress={!oneBox && <CreateJourneyRail stages={journeyStages} t={t} />}
      switcher={!oneBox && !oddlingTransfer && <CreateGoalPicker goal={goal} onChange={pickGoal} />}
      form={<CreateForm {...state} state={state} oneBox={oneBox} />} results={<CreateResults {...state} />} />
  </div></SmartCutShapeSession>;

}

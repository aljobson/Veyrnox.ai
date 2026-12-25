'use client';
import { outputDurationLabel } from '../../_lib/chatMedia';
import { clipCredits } from '../../_lib/tokens';
import { aspectLabel } from '../../../../lib/platformFormats.js';
import { takesImageCount, IMAGE_COUNTS } from '../../_lib/imageBatch';
import { CreateControlMenu } from '../../_components/create/CreateControlMenu';
import { CreateModelList } from './CreateModelList';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { finishingCopy } from '../../../../lib/i18n/messages/motion/finishing.mjs';
import { ChipSelect } from '../../_components/ChipSelect';
import { SmartCutShapeHint } from '../../_components/SmartCutShapeHint';
import { CreateMorePanel } from './CreateMorePanel';

export function CreateChips({
    t, model, modelId, state, fixedDurationLabel, sourceDurationMax, durations, duration, setDuration, accountEpoch,
    aspectOptions, aspect, setAspect, count, setCount, oddlingTransfer
}) {
  return (<>
  <div className="flex flex-wrap gap-2">
    <CreateControlMenu assistantTarget="create.models" label={t('app.create.modelHeading')} value={model?.name || t('app.create.checkingPrices')} icon="cube" closeLabel={t('app.templates.close')}
      disabled={!!oddlingTransfer} data-selected-kind={model?.kind} triggerProps={{ 'data-testid': 'create-model-chip', 'data-model-id': modelId }}>
      <CreateModelList {...state} />
    </CreateControlMenu>
              {model?.kind === 'video' && !fixedDurationLabel && !sourceDurationMax && (
                <ChipSelect assistantTarget="create.duration" aria-label={t("app.create.durationHeading")} options={durations} value={duration} onChange={setDuration} placement="down" icon="timer"
                  formatOption={(option) => t('presets.use.lengthCost', { length: outputDurationLabel(model, Number(option.replace('s', ''))), credits: clipCredits(model.credits, Number(option.replace('s', ''))) })}
                  formatValue={(option) => outputDurationLabel(model, Number(option.replace('s', '')))} />
              )}
              <SmartCutShapeHint actor={accountEpoch} video={model?.kind === 'video'} options={aspectOptions} value={aspect} onChange={setAspect} />
              {aspectOptions.length > 0 && <ChipSelect assistantTarget="create.aspect" aria-label={t("app.create.aspectHeading")} options={aspectOptions} value={aspect} onChange={setAspect} placement="down" icon="frameCorners" formatOption={aspectLabel} formatValue={(option) => option} />}

    {state?.canBatchVideo && <ChipSelect aria-label={tOr(t,'app.workflow.finish.videos',finishingCopy.videos)}
      options={IMAGE_COUNTS} value={state.videoCount} onChange={value => state.setVideoCount(value)}
      placement="down" icon="gridFour" formatValue={value => `×${value}`} formatOption={String} />}
    {takesImageCount(model) && <ChipSelect assistantTarget="create.count" aria-label={t("app.create.imagesHeading")} options={IMAGE_COUNTS} value={count} onChange={setCount} placement="down" icon="gridFour" formatValue={(n) => `×${n}`} formatOption={(n) => String(n)} />}
    <CreateControlMenu assistantTarget="create.more" label={t('app.nav.side.more')} value={t('app.nav.side.more')} icon="sliders" closeLabel={t('app.templates.close')} closeOnSelect={false}>
      <CreateMorePanel {...state} />
    </CreateControlMenu>
  </div></>);
}

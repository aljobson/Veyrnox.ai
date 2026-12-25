'use client';

import { useState } from 'react';
import { takesVideoCount, videoOutputs } from '../../_lib/createSwitchPrice';

// Only a direct choice in the current account and on this offer can multiply a video order.
export function useVideoQuantity(model, epoch, standalone) {
  const [batch, setBatch] = useState(null);
  const canBatchVideo = !!standalone && model?.kind === 'video' && takesVideoCount(model);
  const current = canBatchVideo && batch && batch.modelId === model.id && batch.epoch === epoch;
  if (batch && !current) setBatch(null);
  function setVideoCount(value, id = model?.id) {
    setBatch(value > 1 ? { modelId:id, epoch, count:value } : null);
  }
  return { canBatchVideo, videoCount:current ? videoOutputs(model,batch.count) : 1, setVideoCount };
}

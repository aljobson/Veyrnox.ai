'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMusicCustomDraft } from '../music/useMusicCustomDraft';
import { useMusicOrder } from '../music/useMusicOrder';
import { useMusicServerState } from '../music/useMusicServerState';
import {
  isSunoContract, SUNO_CONTROL_DEFAULTS, sunoCustomQuoteRequest, sunoCustomBlockReason, sunoCustomReady,
  sunoControlsForModel, sunoLimit, sunoSimpleQuoteRequest,
} from '../music/musicSunoForm';

export function useChatMusicGeneration({ active, prompt }) {
  // Song pairs live in the Music generation canvas only. They never create a
  // persisted Chat thread message in this v1 path.
  const order = useMusicOrder({ tool: 'chat', songId: 'new', path: '/music/generations' });
  const server = useMusicServerState({ active, order });
  const { entitlements, quote, busy, clearQuote, quoteRevisionNow, reviewQuote, confirmQuote } = server;
  const sunoModels = useMemo(() => (entitlements?.models || []).filter(isSunoContract), [entitlements]);
  const customModel = sunoModels.find((item) => item.generation_modes?.includes('custom'));
  const [offerId, setOfferId] = useState('ace-step-1.5');
  const [customMode, setCustomMode] = useState(false);
  const [controls, setControls] = useState(SUNO_CONTROL_DEFAULTS);
  const model = customMode
    ? customModel || null
    : sunoModels.find((item) => item.id === offerId) || sunoModels[0] || null;
  const effectiveControls = sunoControlsForModel(model, controls);
  const custom = useMusicCustomDraft({
    active: active && sunoModels.length > 0 && customMode,
    defaultModelId: customModel?.id || 'ace-step-1.5',
    providerContract: customModel?.provider_contract || null,
    onContractStale: server.reload,
  });

  useEffect(() => {
    if (customMode && custom.loaded && customModel?.id && custom.draft.model_id !== customModel.id) custom.update('model_id', customModel.id);
  }, [custom, customMode, customModel]);

  function invalidate() {
    clearQuote();
  }

  // A price is for the words it was asked for.
  const words = customMode ? JSON.stringify([custom.draft.title, custom.draft.lyrics, custom.draft.styles]) : prompt;
  useEffect(() => { clearQuote(); }, [clearQuote, words]);

  function updateControl(field, value) {
    setControls((current) => ({ ...current, [field]: value }));
    invalidate();
  }

  function updateDraft(field, value) {
    custom.update(field, value);
    invalidate();
  }

  function selectOffer(id) {
    setOfferId(id);
    const next = sunoModels.find((item) => item.id === id);
    if (next?.instrumental_only) setControls((current) => ({ ...current, instrumental: true }));
    invalidate();
  }

  function setCustom(next) {
    setCustomMode(next);
    invalidate();
  }

  async function refreshQuoteRequest(freshEntitlements) {
    const serverDraft = await custom.refresh(false);
    const activeModel = freshEntitlements?.models?.find((item) => item.id === serverDraft?.model_id
      && isSunoContract(item) && item.generation_modes?.includes('custom') && item.available !== false);
    return serverDraft && activeModel
      ? sunoCustomQuoteRequest({ model: activeModel, draft: serverDraft, controls: effectiveControls })
      : null;
  }

  async function action() {
    if (busy) return false;
    if (quote || order.lost) return Boolean(await confirmQuote({
      title: customMode ? custom.draft.title.trim() : '',
      text: customMode ? [custom.draft.title, effectiveControls.instrumental ? '' : custom.draft.lyrics, custom.draft.styles].filter(Boolean).join('\n\n') : prompt,
      onContractStale: customMode ? refreshQuoteRequest : undefined,
    }));
    if (!model) return false;
    if (customMode) {
      if (!String(custom.draft.styles || '').trim() || !sunoCustomReady({ model, draft: custom.draft, controls })) return false;
      if (custom.draft.provider_contract !== model.provider_contract) {
        await custom.refresh();
        return false;
      }
      const startedAt = quoteRevisionNow();
      const saved = custom.dirty || custom.status !== 'saved' || !custom.draft.id ? await custom.saveNow() : custom.draft;
      if (!saved) return false;
      return Boolean(await reviewQuote(
        sunoCustomQuoteRequest({ model, draft: saved, controls: effectiveControls }),
        startedAt,
        refreshQuoteRequest,
      ));
    }
    const brief = String(prompt || '').trim();
    if (!brief || Array.from(brief).length > sunoLimit(model, 'prompt')) return false;
    return Boolean(await reviewQuote(sunoSimpleQuoteRequest({ model, prompt: brief, instrumental: effectiveControls.instrumental })));
  }

  const generations = server.generations;
  const draftError = customMode && !custom.loadFailed ? custom.error : '';
  const generating = generations.some((item) => !['succeeded', 'partial', 'failed', 'refunded'].includes(item.state));
  const concurrencyLimit = Number(entitlements?.concurrency_limit) || 4;
  const activeGenerationCount = generations.filter((item) => !['succeeded', 'partial', 'failed', 'refunded'].includes(item.state)).length;
  const hasSharedSlot = activeGenerationCount < concurrencyLimit;
  let blockReason = '';
  if (customMode && sunoCustomBlockReason(customModel)) blockReason = sunoCustomBlockReason(customModel);
  else if (!hasSharedSlot) blockReason = 'concurrency_limit';
  else if (customMode && !String(custom.draft.styles || '').trim()) blockReason = 'style_required';
  else if (customMode && !effectiveControls.instrumental && !String(custom.draft.lyrics || '').trim()) blockReason = 'lyrics_required';
  else if (customMode && !effectiveControls.instrumental && !effectiveControls.rightsConfirmed) blockReason = 'rights_required';
  const canAct = Boolean(model && entitlements?.available && !busy && hasSharedSlot
    && (customMode ? !custom.conflict && String(custom.draft.styles || '').trim() && sunoCustomReady({ model, draft: custom.draft, controls }) : String(prompt || '').trim()));

  return {
    suno: active && (sunoModels.length > 0 || Boolean(order.lost) || generations.length > 0),
    order,
    model, availableModels: sunoModels, offerId, selectOffer,
    customMode, setCustom, custom, controls: effectiveControls, updateControl, updateDraft,
    quote, busy, error: draftError || server.error, errorCode: draftError || server.errorCode, action, canAct, blockReason,
    sending: Boolean(busy), jobKind: 'audio',
    generations, generating, activeGenerationCount, concurrencyLimit, hasSharedSlot,
    clearJobs: server.clearGenerations,
    refreshGeneration: server.refreshGeneration,
    balance: entitlements?.balance ?? null,
    cost: quote?.total_credits ?? model?.total_credits ?? null,
    promptMax: sunoLimit(model, 'prompt'),
    loading: active && entitlements === null && !server.error,
    resolved: entitlements !== null || Boolean(server.error),
    reload: server.reload,
  };
}

'use client';
import { sourceList, publicSlotMax, editSlotSource, sourcesForModel } from '../../../../lib/generationSourceSlots.mjs';
import { useState, useRef, useEffect } from 'react';
import { fetchSwapAvailability } from '../../_lib/templateSwapClient.mjs';
import { swapTemplateHref } from '../../_lib/createSwapTemplate.js';
import { fetchTemplate } from '../../_lib/useTemplates';
import { templateModelId } from '../../_lib/tokens';
import { draftForTemplate } from '../../_lib/templateDraft';
import { nearestOption } from '../../../../lib/aspectShapes.mjs';
import { needsConversion, prepareUploads } from '../../_lib/uploadConvert.mjs';
import { attachPool, planAttachments } from '../../../../lib/createAttach.mjs';

export function useCreateSources({
    draftRecovery, setAttachNotice, setConsent, setSources, media, router, models, t, attachSeq, setAttachConverting,
    setTemplateData, setPresetParam, setGoal, setTier, chooseModel, setPrompt, setDuration, setNegative, modelId,
    aspectOptions, setAspect, incomingAspect, model, sources, setAddFilesOpen, sourceEpoch, setSwitchOffer, switchOffer,
    setDrawing
}) {
  function pickSource(slot, file, asset = null, index) {
    draftRecovery.sourceEdited();
    if (file || asset) setAttachNotice('');
    setConsent(true);
    setSources(previous => {
      const old = sourceList(previous[slot]);
      const removed = index !== undefined ? old[index] : publicSlotMax(media[slot]) === 1 || (!file && !asset) ? old : [];
      for (const item of sourceList(removed)) if (item?.file) URL.revokeObjectURL(item.previewUrl);
      const source = file ? { file, previewUrl: URL.createObjectURL(file) } : asset ? { assetId: asset.id, previewUrl: asset.url, label: asset.label } : null;
      return editSlotSource(previous, slot, source, index, publicSlotMax(media[slot]));
    });
  }

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templatePicking, setTemplatePicking] = useState(false);
  const [templatePickError, setTemplatePickError] = useState('');
  // Picking a template here does what arriving on ?preset=<id> does: its model,
  // prompt and settings load, and the user's own files stay where the new model
  // has a slot for them. The template is a reference only; nothing is charged.
  async function applyTemplate(card) {
    if (templatePicking) return;
    setTemplatePicking(true);
    setTemplatePickError('');
    try {
      // A live swap template runs on the swap screen, which sends the template's own clip.
      if (await fetchSwapAvailability(card.id)) { setTemplatesOpen(false); router.push(swapTemplateHref(card.id)); return; }
      const preset = await fetchTemplate(card.id); // the picker lists cards; the prompt comes with the whole template
      const nextId = preset && templateModelId(preset);
      const nextModel = models.find((m) => m.id === nextId);
      const draft = preset && draftForTemplate(preset, nextId);
      if (!preset || !nextModel || !draft) { setTemplatePickError(t('presets.swap.unavailable')); return; }
      attachSeq.current += 1; // a paperclip conversion still running must not undo this choice
      setAttachConverting(false);
      setAttachNotice('');
      setTemplateData(preset);
      setPresetParam(preset.id);
      setGoal(nextModel.kind || 'all');
      setTier(null);
      chooseModel(nextId);
      setPrompt(draft.prompt);
      if (draft.durationSeconds) setDuration(`${draft.durationSeconds}s`);
      setNegative(draft.negativePrompt);
      if (draft.aspect) {
        if (nextId === modelId) { const nearest = nearestOption(draft.aspect, aspectOptions); if (nearest) setAspect(nearest); }
        else incomingAspect.current = draft.aspect;
      }
      setSources((previous) => {
        const { sources: kept, dropped } = sourcesForModel(previous, nextModel.media);
        for (const item of dropped) if (item?.file) URL.revokeObjectURL(item.previewUrl);
        return kept;
      });
      setTemplatesOpen(false);
    } catch {
      setTemplatePickError(t('presets.swap.unavailable'));
    } finally {
      setTemplatePicking(false);
    }
  }
  // The always-visible paperclip: the files' types pick the slots on the open model, which never changes
  // (files it has no slot for are refused); with no model open the files choose one.
  // HEIC, AVIF, GIF, MOV and WebM are converted to a stored type first (uploadConvert.mjs).
  // A newer attach supersedes one still converting, and the plan is made
  // against the page as it is when conversion ends, not when it started.
  const latestAttach = useRef(null);
  useEffect(() => { latestAttach.current = { models, model, sources }; });
  // Files from the Add files dialog, in the order picked: device files ({file}) and
  // generated ones ({asset}). A generated file stands in by its type until a slot takes it.
  // The current model is always kept (a template's model stays).
  async function attachFiles(entries) {
    setAddFilesOpen(false);
    const seq = ++attachSeq.current;
    const epoch = sourceEpoch.current;
    const picked = entries.filter(entry => entry.file).map(entry => entry.file);
    if (picked.some(needsConversion)) { setAttachNotice(t('app.create.convert.working')); setAttachConverting(true); }
    const items = [], failed = [];
    try {
      for (const entry of entries) {
        if (entry.asset) { items.push({ type: entry.asset.mimeType, asset: entry.asset }); continue; }
        const ready = await prepareUploads([entry.file]);
        items.push(...ready.files); failed.push(...ready.failed);
      }
    } finally { if (attachSeq.current === seq) setAttachConverting(false); }
    if (attachSeq.current !== seq) return;
    if (sourceEpoch.current !== epoch) { setAttachNotice(''); return; }
    const { models: currentModels, model: currentModel, sources: currentSources } = latestAttach.current;
    const failure = failed.length ? t(`app.create.convert.${failed[0].code}`) : '';
    const pool = attachPool(currentModels, currentModel);
    const plan = planAttachments(pool, currentModel, items);
    if (!plan) {
      // Say which model is open and which one takes the files; moving the page is the person's tap on Switch.
      const other = currentModel && !failure ? planAttachments(attachPool(currentModels, null).filter(candidate => !candidate.gated), currentModel, items) : null;
      if (other && other.model.id !== currentModel.id) {
        setSwitchOffer(other);
        setAttachNotice(t('app.create.attach.cantUse', { current: currentModel.name, name: other.model.name }));
        return;
      }
      setAttachNotice(failure || t('app.create.attach.unsupported'));
      return;
    }
    setSwitchOffer(null);
    placePlan(plan, currentModel, currentSources, failure);
  }

  // Puts the planned files on the form, moving to the plan's model when it is a different one.
  function placePlan(plan, currentModel, currentSources, failure = '') {
    const switched = plan.model.id !== currentModel?.id;
    setAttachNotice([failure, switched && t('app.create.attach.switched', { name: plan.model.name }), plan.unused.length && t('app.create.attach.unused', { count: plan.unused.length })].filter(Boolean).join(' '));
    if (switched) { setPresetParam(null); setGoal(plan.model.kind); chooseModel(plan.model.id); }
    for (const source of Object.values(currentSources).flatMap(sourceList)) if (source.file) URL.revokeObjectURL(source.previewUrl);
    setSources({});
    const positions = {};
    for (const { slot, file } of plan.assignments) pickSource(slot, file.asset ? null : file, file.asset || null, (positions[slot] = (positions[slot] || 0) + 1) - 1);
  }
  function switchForFiles() {
    const offer = switchOffer;
    if (!offer) return;
    setSwitchOffer(null);
    placePlan(offer, latestAttach.current.model, latestAttach.current.sources);
  }

  function applyDrawing(file) {
    setDrawing(false);
    pickSource('image', file, null, 0);
  }


  return { pickSource, templatesOpen, setTemplatesOpen, templatePicking, templatePickError, setTemplatePickError, applyTemplate, attachFiles, switchForFiles, applyDrawing };
}

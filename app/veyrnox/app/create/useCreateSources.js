'use client';
import { sourceList, publicSlotMax, editSlotSource } from '../../../../lib/generationSourceSlots.mjs';
import { useState, useRef, useEffect } from 'react';
import { fetchSwapAvailability } from '../../_lib/templateSwapClient.mjs';
import { swapTemplateHref } from '../../_lib/createSwapTemplate.js';
import { fetchTemplate } from '../../_lib/useTemplates';
import { templateModelId } from '../../_lib/tokens';
import { draftForTemplate } from '../../_lib/templateDraft';
import { nearestOption } from '../../../../lib/aspectShapes.mjs';
import { needsConversion, prepareUploads } from '../../_lib/uploadConvert.mjs';
import { attachPool, attachSlotFor, planAttachments } from '../../../../lib/createAttach.mjs';
import { fitSources, placeFiles } from '../../../../lib/createLeftOut.mjs';

export function useCreateSources({
    draftRecovery, setAttachNotice, setConsent, setSources, media, takes, router, models, t, attachSeq, setAttachConverting,
    setTemplateData, setPresetParam, setGoal, setTier, chooseModel, setPrompt, setDuration, setNegative, modelId,
    aspectOptions, setAspect, incomingAspect, model, sources, setAddFilesOpen, sourceEpoch, switchOffer,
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
  // prompt and settings load, and the user's own files stay on the form, shown as
  // left out when the new model has no slot for them. The template is a reference only; nothing is charged.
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
      setSources(previous => fitSources(nextModel.media, previous));
      setTemplatesOpen(false);
    } catch {
      setTemplatePickError(t('presets.swap.unavailable'));
    } finally {
      setTemplatePicking(false);
    }
  }
  // The always-visible paperclip: the files' types pick the slots on the open model, which never changes
  // (files it has no slot for stay on the form as left out); with no model open the files choose one.
  // HEIC, AVIF, GIF, MOV and WebM are converted to a stored type first (uploadConvert.mjs).
  // A newer attach supersedes one still converting, and the plan is made
  // against the page as it is when conversion ends, not when it started.
  const latestAttach = useRef(null);
  useEffect(() => { latestAttach.current = { models, model, takes, sources }; });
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
    const { models: currentModels, model: currentModel, takes: currentTakes, sources: currentSources } = latestAttach.current;
    const failure = failed.length ? t(`app.create.convert.${failed[0].code}`) : '';
    const pool = attachPool(currentModels, currentModel);
    const plan = planAttachments(pool, currentModel, items);
    const known = items.map(item => ({ kind: attachSlotFor(item), source: item.asset ? { assetId: item.asset.id, previewUrl: item.asset.url, label: item.asset.label } : { file: item } })).filter(item => item.kind);
    // Nothing to place: no model takes these types, or (with no model open) none takes them together.
    if (!known.length || (!currentModel && !plan)) { setAttachNotice(failure || t('app.create.attach.unsupported')); return; }
    if (!currentModel) openModel(plan.model);
    setAttachNotice([failure, !currentModel && t('app.create.attach.switched', { name: plan.model.name }), known.length < items.length && t('app.create.attach.unsupported')].filter(Boolean).join(' '));
    draftRecovery.sourceEdited();
    setConsent(true);
    const placed = placeFiles(currentModel ? currentTakes : plan.model.media, currentSources, known.map(({ kind, source }) => ({ kind, source: source.file ? { ...source, previewUrl: URL.createObjectURL(source.file) } : source })));
    for (const source of placed.released) if (source.file) URL.revokeObjectURL(source.previewUrl);
    setSources(placed.sources);
  }

  function openModel(next) {
    setPresetParam(null);
    setGoal(next.kind);
    chooseModel(next.id);
  }
  // The tap on Switch: the files already on the form move to the offered model's slots.
  function switchForFiles() {
    if (!switchOffer) return;
    const next = switchOffer.model;
    attachSeq.current += 1; // a paperclip conversion still running belongs to the model left behind
    setAttachConverting(false);
    openModel(next);
    setAttachNotice(t('app.create.attach.switched', { name: next.name }));
    draftRecovery.sourceEdited();
    setSources(previous => fitSources(next.media, previous));
  }

  function applyDrawing(file) {
    setDrawing(false);
    pickSource('image', file, null, 0);
  }


  return { pickSource, templatesOpen, setTemplatesOpen, templatePicking, templatePickError, setTemplatePickError, applyTemplate, attachFiles, switchForFiles, applyDrawing };
}

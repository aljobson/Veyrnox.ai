'use client';
import { useCallback, useEffect, useState } from 'react';
import { MODELS, kindOf } from './tokens.js';
import { fallbackCapabilitiesFor } from '../../../lib/fallbackModelCapabilities.js';
import { GENERATION_PROMPT_MAX } from '../../../lib/generationPromptLimits.js';
import { pricedDuration } from '../../../lib/veoLiteDuration.js';
import { internalModelId } from '../../../lib/publicModelIds.js';

// Normalised shape shared by every consumer:
// { id, name, modality (full API value or null), kind ('video'|'image'|'audio'), credits, gated, durations, media? }
const FALLBACK_DURATIONS = [5];

export function fromFallback() {
  return MODELS.filter((m) => !m.staged).map((m) => {
    const capabilities = fallbackCapabilitiesFor(m.id);
    const inputs = capabilities?.inputs || {};
    return ({
    id: m.id, name: m.name, kind: m.kind, modality: m.modality || null, credits: m.credits, gated: !!m.gated || !!m.premium,
    durations: capabilities?.lengths || m.durations || FALLBACK_DURATIONS,
    media: capabilities?.media || {},
    outputStems: capabilities?.outputStems || null,
    aspects: inputs.aspect_ratio?.values || null,
    presentation: capabilities?.presentation || {},
    durationInput: inputs.duration || null,
    resolutions: inputs.output_resolution?.values || [],
    resolutionTiers: capabilities?.resolutionTiers || null,
    audioOptions: inputs.audio_enabled?.values || [],
    takesTopic: !!inputs.topic,
    isEdit: !!inputs.clips || ['seedance-2.5-edit', 'seedance-2.5-extend'].includes(m.id),
    takesPlan: !!inputs.plan_id,
    takesSeed: !!inputs.seed,
    takesNegative: !!inputs.negative_prompt,
    takesLoop: inputs.loop?.type === 'bool',
    negativeMax: inputs.negative_prompt?.max,
    takesVoice: !!inputs.voice_description,
    takesPrompt: !!inputs.prompt,
    promptMax: inputs.prompt?.max || GENERATION_PROMPT_MAX,
    isSpeech: capabilities?.kind === 'speech',
  });
  });
}

export function fromApi(models) {
  return models.map((m) => ({
    // The API shows supplier-neutral ids; the app keeps working in catalog keys (lib/publicModelIds.js).
    id: internalModelId(m.id), name: m.name, kind: kindOf(m.modality), modality: m.modality || null, credits: m.credits, gated: !!m.gated || !!m.premium, bestValue: !!m.bestValue,
    // An older Worker that predates `durations` omits it; 5s only is the
    // safe read, and it is what the gateway accepts everywhere.
    declaredDuration: Boolean(m.durations?.length),
    durations: Array.isArray(m.durations) && m.durations.length ? m.durations.map(seconds => pricedDuration(internalModelId(m.id), seconds)) : FALLBACK_DURATIONS,
    // Reference slots from the capability registry, e.g. { image: { required } }.
    media: (m.capabilities && m.capabilities.media) || {},
    outputStems: m.capabilities?.outputStems || null,
    // Aspect ratios this model accepts, or null when it takes none.
    aspects: m.capabilities?.inputs?.aspect_ratio?.values || null,
    // Customer-facing facts about the one output tier this catalog price buys.
    presentation: m.capabilities?.presentation || {},
    durationInput: m.capabilities?.inputs?.duration || null,
    resolutions: m.capabilities?.inputs?.output_resolution?.values || [],
    resolutionTiers: m.capabilities?.resolutionTiers || null,
    audioOptions: m.capabilities?.inputs?.audio_enabled?.values || [],
    promptFields: m.capabilities?.inputs,
    // Auto Short (ADR-0029): takes a topic instead of a prompt.
    takesTopic: !!m.capabilities?.inputs?.topic,
    // Clip Editor: edits Library files, so it is started from the Library, never Create.
    isEdit: !!m.capabilities?.inputs?.clips || ['seedance-2.5-edit', 'seedance-2.5-extend'].includes(m.id),
    // Video agent (ADR-0074): bought from an approved plan on its own page, never from the picker.
    takesPlan: !!m.capabilities?.inputs?.plan_id,
    // Optional settings the gateway accepts for this model.
    takesSeed: !!m.capabilities?.inputs?.seed,
    takesNegative: !!m.capabilities?.inputs?.negative_prompt,
    takesLoop: m.capabilities?.inputs?.loop?.type === 'bool',
    negativeMax: m.capabilities?.inputs?.negative_prompt?.max,
    // Speech in a voice the user describes in words; the description is required.
    takesVoice: !!m.capabilities?.inputs?.voice_description,
    takesPrompt: !!m.capabilities?.inputs?.prompt,
    promptMax: m.capabilities?.inputs?.prompt?.max || GENERATION_PROMPT_MAX,
    // Speech reads the prompt aloud, so the studio never offers it the starter prompt.
    isSpeech: m.capabilities?.kind === 'speech',
  }));
}

// Public, unauthenticated GET /api/catalog. Falls back to tokens.js MODELS so
// the UI never renders an empty picker. `live` tells callers which path won.
export function useCatalog(retry = 0) {
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh(n => n + 1), []);
  const [state, setState] = useState({ models: fromFallback(), live: false, loading: true });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (retry || refresh) setState(s => ({ ...s, wasLive: s.live || s.wasLive, live: false, loading: true }));
      try {
        // Default caching on purpose: /api/catalog serves
        // `public, max-age=60, s-maxage=300`. `no-store` threw that away and
        // made every page mount a fresh Worker round trip.
        const res = await fetch('/api/catalog', retry || refresh ? { cache: 'no-store' } : undefined);
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        if (!Array.isArray(data?.models) || !data.models.length) throw new Error('empty');
        if (!cancelled) setState({ models: fromApi(data.models), live: true, loading: false });
      } catch {
        if (!cancelled) setState((s) => ({ ...s, live: s.live || Boolean(s.wasLive), loading: false }));
      }
    })();
    return () => { cancelled = true; };
  }, [retry, refresh]);
  return { ...state, reload };
}

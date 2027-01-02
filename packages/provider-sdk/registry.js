// Server-only adapter boundary. Preserve existing provider and orchestrator behavior.
import { submitJob } from '../adapters/fal.js';
import * as grsai from '../adapters/grsai.js';
import * as byteplus from '../adapters/byteplus.js';
import * as kie from '../adapters/kie.js';
import * as crun from '../adapters/crun.js';
import * as higgsfield from '../adapters/higgsfield.js';
import * as openrouter from '../adapters/openrouter.js';
import { capabilityFor, checkInputs, shapePayload } from '../../lib/modelCapabilities.js';
import { promptOverLimit } from '../../lib/promptRouteLimits.js';
import { envConfig } from '../db/supabase-client.js';
import { envConfig as r2EnvConfig, isConfigured as r2IsConfigured } from '../adapters/r2.js';
import { start as startAutoShort, parentRef } from '../../lib/autoShort.js';
import { TOPIC_RE } from '../../lib/autoShortSteps.js';
import { runtimeDeps, runtimeKeys } from '../../lib/autoShortRuntime.js';
import { appRuntimeFlag } from '../../lib/appRuntime.js';
import { start as startClipEdit, parentRef as clipEditRef } from '../../lib/clipEdit.js';
import { start as startMontage, parentRef as montageRef } from '../../lib/montage.js';
import { montageDeps, runtimeConfig as montageConfig } from '../../lib/montageRuntime.js';
import { BRIEF_RE } from '../../lib/montagePlan.js';
import { submitCrunAtBoundary } from '../../lib/crunSubmitBoundary.js';
import { crunCallbackUrl } from '../../lib/crunCallback.js';

const PROVIDERS = {
    fal: {
        key: () => process.env.FAL_KEY,
        check: (record, _modelRow, inputs) => checkInputs(record, inputs),
        submit: (job, record, apiKey, publicHost, sources, options) => submitJob(
            { ...job, inputs: shapePayload(record, job.inputs, sources) },
            { ...options, falKey: apiKey, webhookBaseUrl: new URL('/api/webhook/fal', publicHost).toString() },
        ),
    },
    kie: {
        key: () => process.env.KIE_API_KEY,
        check: (record, modelRow, inputs) => {
            const own = checkInputs(record, inputs);
            if (!own.ok) return own;
            const target = kie.parseEndpoint(modelRow.provider_endpoint);
            return target ? kie.buildRequest(target, inputs) : { ok: false, error: 'provider_unsupported' };
        },
        submit: (job, _record, apiKey, publicHost) => kie.submitTask(job,
            { apiKey, callbackUrl: new URL('/api/webhook/kie', publicHost).toString() }),
    },
    grsai: {
        key: () => r2IsConfigured(r2EnvConfig()) ? process.env.GRSAI_API_KEY : null,
        check: (_record, modelRow, inputs) => grsai.buildRequest(modelRow.provider_endpoint, inputs),
        submit: (job, _record, apiKey) => grsai.submitTask(job, { apiKey }),
    },
    // BytePlus ModelArk (ADR-0058): polling only, so a job is only accepted
    // when R2 is configured for the sweep to copy the 24-hour output into.
    byteplus: {
        key: () => r2IsConfigured(r2EnvConfig()) ? process.env.BYTEPLUS_API_KEY : null,
        check: (_record, modelRow, inputs) => byteplus.buildRequest(modelRow.provider_endpoint, inputs),
        submit: (job, _record, apiKey) => byteplus.submitTask(job, { apiKey }),
    },
    // Crun (ADR-0256 phase 5): found by polling; its callback (ADR-0382 amendment 1) only makes us look sooner. A job is
    // accepted only when R2 is configured for the sweep to copy the 14-day output into. Off unless CRUN_ENABLED is exactly "true"
    // (absent is off): with the flag off key() is null, so a hop never builds a Crun request and a
    // primary Crun route answers gateway_not_configured.
    crun: {
        key: () => (process.env.CRUN_ENABLED === 'true' && r2IsConfigured(r2EnvConfig()) ? process.env.CRUN_API_KEY : null),
        // Most Crun builders do not measure the prompt, so the record's limit is checked here: for admission and for a hop.
        check: (record, modelRow, inputs) => {
            const target = crun.parseEndpoint(modelRow.provider_endpoint);
            if (!target) return { ok: false, error: 'provider_unsupported' };
            const built = crun.buildRequest(target, inputs, { lite4k: record?.lite4k === true });
            if (built.ok && promptOverLimit(record ?? capabilityFor(modelRow.provider_endpoint), inputs)) return { ok: false, error: 'inputs_invalid:prompt' };
            return built;
        },
        submit: async (job, record, apiKey, _publicHost, _sources, options) => submitCrunAtBoundary(job, {
            apiKey,
            callbackUrl: await crunCallbackUrl(job.job_id),
            cfg: envConfig(),
            reservationKey: `generic:${job.job_id}:${crypto.randomUUID()}`,
            purpose: 'generic.create',
            submit: (submitJob, submitOptions) => crun.submitTask(submitJob, { ...submitOptions, lite4k: record?.lite4k === true, faceIdentity: options?.faceIdentity === true }),
        }),
    },
    // Higgsfield (ADR-0256 phase 5): polling only (no callback registered), so a job is accepted only when R2 is
    // configured for the sweep to copy the seven-day output into. Off unless HIGGSFIELD_ENABLED is exactly "true"
    // (absent is off): with the flag off key() is null, so a hop never builds a Higgsfield request and a
    // primary Higgsfield route answers gateway_not_configured.
    higgsfield: {
        key: () => (process.env.HIGGSFIELD_ENABLED === 'true' && r2IsConfigured(r2EnvConfig()) ? process.env.HIGGSFIELD_API_KEY : null),
        check: (_record, modelRow, inputs) => {
            const target = higgsfield.parseEndpoint(modelRow.provider_endpoint);
            return target ? higgsfield.buildRequest(target, inputs) : { ok: false, error: 'provider_unsupported' };
        },
        submit: (job, _record, apiKey) => higgsfield.submitTask(job, { apiKey }),
    },
    openrouter: {
        key: () => process.env.OPENROUTER_API_KEY,
        check: (record, modelRow, inputs) => {
            const own = checkInputs(record, inputs);
            return own.ok ? openrouter.buildRequest(modelRow.provider_endpoint, inputs) : own;
        },
        submit: (job, _record, apiKey, publicHost) => openrouter.submitVideo(job,
            { apiKey, callbackUrl: new URL('/api/webhook/openrouter', publicHost).toString() }),
    },
    // Auto Short: no single provider call. The orchestrator writes the script,
    // then submits the voice and scenes; their webhooks drive the rest.
    veyrnox: {
        key: () => ((runtimeKeys() || (montageConfig() && process.env.MONTAGE_PLAN_SECRET)) && r2IsConfigured(r2EnvConfig()) ? 'configured' : null),
        check: (record, _modelRow, inputs) => {
            const own = checkInputs(record, inputs);
            if (!own.ok) return own;
            if (record.agent) {
                if (process.env.AGENT_VIDEO_ENABLED !== 'true') return { ok: false, error: 'video_agent_unavailable' };
                return BRIEF_RE.test(inputs.brief) ? { ok: true } : { ok: false, error: 'inputs_invalid:brief' };
            }
            if (record.edit) return own;
            if (record.story && !(appRuntimeFlag('autoShortPublicFigures') && process.env.CRUN_API_KEY)) return { ok: false, error: 'story_unavailable' };
            return TOPIC_RE.test(inputs.topic) ? { ok: true } : { ok: false, error: 'inputs_invalid:topic' };
        },
        submit: async (job, record, _key, publicHost) => {
            if (record.agent) {
                const deps = montageDeps({ cfg: envConfig(), r2cfg: r2EnvConfig(), ...montageConfig() });
                const r = await startMontage({ jobId: job.job_id, brief: job.inputs.brief, planId: job.inputs.plan_id, aspect: job.inputs.aspect_ratio || '9:16', narrationText: job.inputs.narration_text }, deps);
                return r.ok ? { ok: true, providerJobId: montageRef(job.job_id) } : { ok: false, error: r.error, errorCode: r.error };
            }
            const deps = runtimeDeps({ cfg: envConfig(), r2cfg: r2EnvConfig(), publicHost, ...runtimeKeys() });
            if (record.edit) {
                const r = await startClipEdit({ jobId: job.job_id, edit: job.inputs.edit }, deps);
                return r.ok ? { ok: true, providerJobId: clipEditRef(job.job_id) } : { ok: false, error: r.error, errorCode: r.error };
            }
            const r = await startAutoShort({ jobId: job.job_id, topic: job.inputs.topic, story: record.story === true }, deps);
            return r.ok ? { ok: true, providerJobId: parentRef(job.job_id) } : { ok: false, error: r.error, errorCode: r.error };
        },
    },
};

/** Registry membership, never prototype-chain lookup. */
export function providerFor(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(PROVIDERS, id) ? PROVIDERS[id] : null;
}

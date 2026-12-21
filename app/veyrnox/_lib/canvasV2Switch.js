import { appRuntimeFlag } from '../../../lib/appRuntime.js';

// Canvas V2 Phase 1 switch. Read on the server for each request; only the exact string 'true' turns it on.
// Production keeps it in the APP_RUNTIME_FLAGS key canvasV2 (the Worker is at its 128 text-binding cap, ADR-0113 amendment 1).
// CANVAS_V2_ENABLED stays as a direct override for staging and tests.
export function canvasV2Enabled(env = process.env) {
  return env?.CANVAS_V2_ENABLED === 'true' || appRuntimeFlag('canvasV2', env);
}

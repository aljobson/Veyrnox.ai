// Canvas V2 Phase 1 switch. Read on the server for each request; only the exact string 'true' turns it on.
// It ships off: production keeps today's Canvas until Paul records the gates and the owner turns it on.
export function canvasV2Enabled(env = process.env) {
  return env?.CANVAS_V2_ENABLED === 'true';
}

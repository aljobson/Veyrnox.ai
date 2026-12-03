/**
 * Crun's own clock for one task, from TaskInfo (docs.crun.ai/models/common/get-task-info, read 2026-11-30):
 * `create_at` and `complete_at` are Unix seconds, `duration_s` the execution time. Together with our own
 * `webhook_events.created_at` (when we noticed) they split a slow job into Crun's queue, Crun's run and
 * our detection lag. Numbers only; anything else is left out.
 */
const MS_ABOVE = 1e12; // the same page calls complete_at milliseconds in one sentence

const unixSeconds = (value) => Number.isFinite(value) && value > 0
    ? Math.floor(value >= MS_ABOVE ? value / 1000 : value) : null;

/** @returns {{createdAt?:number, completedAt?:number, runSeconds?:number}|null} */
export function crunTaskTiming(task) {
    const out = {};
    const createdAt = unixSeconds(task?.create_at);
    const completedAt = unixSeconds(task?.complete_at);
    if (createdAt !== null) out.createdAt = createdAt;
    if (completedAt !== null) out.completedAt = completedAt;
    if (Number.isInteger(task?.duration_s) && task.duration_s >= 0 && task.duration_s < 86_400) out.runSeconds = task.duration_s;
    return Object.keys(out).length ? out : null;
}

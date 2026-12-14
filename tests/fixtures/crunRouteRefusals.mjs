/**
 * Crun replies with code 455 or 505, shared by the adapter, order, song, video shot and lip sync tests.
 * A reply is a refusal only when it can be read and holds nothing that could describe work.
 */
const withCode = (bodies) => (code) => bodies.map((body) => ({ code, ...body }));

/** Nothing here could describe work: the order is refused. */
export const cleanReplies = withCode([
  {}, { message: 'vendor text' }, { msg: 'vendor text' }, { message: null },
  { data: null }, { data: '' }, { data: {} }, { data: [] }, { message: 'vendor text', data: null },
]);

/** Each of these could describe work, wherever it stands: the order is held. */
export const unclearReplies = withCode([
  // A list
  { data: [{ id: 'task-a' }] }, { data: [{ task_id: 'task-a' }] }, { data: [{}, { taskId: 'task-a' }] }, { data: ['task-a'] }, { data: [[]] }, { data: [null] },
  // An object, also nested or with a name we do not know
  { data: { task_id: 'task-a' } }, { data: { taskId: 'task-a' } }, { data: { id: 'task-a' } }, { data: { task_id: 7 } }, { data: { task_id: null } },
  { data: { task: { id: 'task-a' } } }, { data: { tasks: [{ id: 'task-a' }] } }, { data: { result: { items: [{ uuid: 'task-a' }] } } }, { data: { status: 'pending' } },
  // Plain values
  { data: 'task-a' }, { data: ' ' }, { data: 7 }, { data: 0 }, { data: true }, { data: false },
  // The top level
  { task_id: 'task-a' }, { taskId: 'task-a' }, { id: 'task-a' }, { job_id: 'task-a' }, { task_id: null }, { ID: 7 },
  { task: { id: 'task-a' } }, { tasks: ['task-a'] }, { result: { id: 'task-a' } }, { data: null, output: 'task-a' },
  { message: { task_id: 'task-a' } }, { msg: ['task-a'] },
]);

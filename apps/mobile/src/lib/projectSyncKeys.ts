const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ID = new RegExp(`^${UUID}$`, 'i');
const CHOICE = new RegExp(`^(?:editor\\.cloud-sync\\.v1:${UUID}|editor\\.cloud-sync\\.v2:${UUID}\\.${UUID})$`, 'i');

export const isId = (value: string | null | undefined): value is string => !!value && ID.test(value);
export const plainChoiceKey = (projectId: string) => `editor.cloud-sync.v1:${projectId}`;
export const ownerChoicePrefix = (owner: string) => `editor.cloud-sync.v2:${owner}.`;

/** The one test for a saved sync choice. Session clean-up keeps these records; only account deletion removes them. */
export const isSyncChoiceKey = (key: string) => CHOICE.test(key);

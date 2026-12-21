// Projects the owner removed from the Brand kit list. Only this list changes: the project, its files and its edits
// stay on the server and in the Library. Kept in this browser, per account and workspace.
const keyOf = (accountId, workspaceId) => `veyrnox_brand_hidden_projects:${accountId}:${workspaceId}`;
const MAX_HIDDEN = 500;

export function readHiddenBrandProjects(accountId, workspaceId, storage) {
  if (!accountId || !workspaceId) return [];
  try {
    // Reading localStorage itself throws when the browser blocks storage, so it stays inside the try.
    const ids = JSON.parse((storage ?? globalThis.localStorage).getItem(keyOf(accountId, workspaceId)) || '[]');
    return Array.isArray(ids) ? ids.filter(id => typeof id === 'string').slice(-MAX_HIDDEN) : [];
  } catch { return []; }
}

/** Returns the new list. A browser that cannot store it still hides the project until the page is reloaded. */
export function hideBrandProject(accountId, workspaceId, projectId, hidden, storage) {
  const next = [...hidden.filter(id => id !== projectId), projectId].slice(-MAX_HIDDEN);
  try { if (accountId && workspaceId) (storage ?? globalThis.localStorage).setItem(keyOf(accountId, workspaceId), JSON.stringify(next)); } catch { /* see above */ }
  return next;
}

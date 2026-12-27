import { gatewayFetch } from '../../../_lib/gateway.js';

const query = (values) => new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString();
const page = (path, filters, cursor) => gatewayFetch(`${path}?${query({ ...filters, cursor })}`);

export const inboxPage = (filters, cursor) => page('/social/inbox', filters, cursor);
export const contactsPage = (filters, cursor) => page('/social/contacts', filters, cursor);

export const threadKey = (thread) => thread.id;
export const contactKey = (contact) => `${contact.account_id}:${contact.external_id}`;

/** Add a page to a list. A row that moved between two reads is shown once. */
export function joinPages(rows, next, key) {
  const seen = new Set(rows.map(key));
  return [...rows, ...next.filter((row) => !seen.has(key(row)))];
}

/** Read conversations again from the top, as many pages as were on screen. */
export async function inboxPages(filters, atLeast, read = inboxPage) {
  let result = await read(filters);
  while (result.next_cursor && result.threads.length < atLeast) {
    const next = await read(filters, result.next_cursor);
    result = { ...next, threads: joinPages(result.threads, next.threads, threadKey) };
  }
  return result;
}

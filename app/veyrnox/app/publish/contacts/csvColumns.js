const FIELDS = { tags: 'tags', subscription_status: 'subscriptionStatus', notes: 'notes' };

/** Leave out what the file has no column for, so importing it again keeps the saved value. `contacts` is the parsed file. */
export function keepOnlyFileColumns(text, contacts) {
  const header = text.split('\n').find((line) => line.replace(/[",\r]/g, '').trim()) || '';
  const columns = new Set(header.split(',').map((name) => name.replaceAll('"', '').trim().toLowerCase()));
  const absent = Object.entries(FIELDS).filter(([column]) => !columns.has(column)).map(([, field]) => field);
  return contacts.map((contact) => Object.fromEntries(Object.entries(contact).filter(([field]) => !absent.includes(field))));
}

import { deleteConfirmMessage, editsUsing } from '../src/lib/editsUsing';
import { CONFIRM_MESSAGE } from '../src/lib/deleteCreation';

const job = '11111111-1111-4111-8111-111111111111';
const project = (id: string) => ({ id, workspace_id: 'w1', name: id, version: 1, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' });
const api = (documents: Record<string, unknown>, fail: string[] = []) => ({ request: async (path: string) => {
    if (path === '/api/v1/workspaces') return { workspaces: [{ id: 'w1', name: 'Studio', is_default: true }] };
    if (path.startsWith('/api/v1/projects?')) return { projects: Object.keys(documents).map(project) };
    const id = path.split('/')[4];
    if (fail.includes(id)) throw new Error('down');
    return { revision: 1, document: documents[id] };
} }) as never;
const uses = { timeline: { media: { [`j-${job}`]: {} } } };

test('counts the edits that use the creation', async () => {
    await expect(editsUsing(api({ a: uses, b: {}, c: uses }), job)).resolves.toBe(2);
});
test('says none only when every edit was read', async () => {
    await expect(editsUsing(api({ a: {} }), job)).resolves.toBe(0);
    await expect(editsUsing(api({ a: {}, b: {} }, ['b']), job)).resolves.toBeNull();
});
test('is unknown when there are more edits than it reads', async () => {
    const many = Object.fromEntries(Array.from({ length: 31 }, (_, index) => [`p${index}`, {}]));
    await expect(editsUsing(api(many), job)).resolves.toBeNull();
});
test('the confirm keeps the permanent-delete wording and adds what is known', () => {
    expect(deleteConfirmMessage(0)).toBe(CONFIRM_MESSAGE);
    expect(deleteConfirmMessage(2)).toContain('2');
    expect(deleteConfirmMessage(2)).toContain(CONFIRM_MESSAGE);
    expect(deleteConfirmMessage(null)).toContain(CONFIRM_MESSAGE);
    expect(deleteConfirmMessage(null)).not.toBe(CONFIRM_MESSAGE);
});

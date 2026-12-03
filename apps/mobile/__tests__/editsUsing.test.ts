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
test('shows no count when only part of the check finished', async () => {
    await expect(editsUsing(api({ a: uses, b: uses }, ['b']), job)).resolves.toBeNull();
});
test('counts media references only, including a separated stem', async () => {
    const typed = { timeline: { media: {}, text: [{ text: `j-${job}` }, { text: job }] } };
    const stem = { sequences: [{ timeline: { media: { [`j-${job}--vocals`]: {} } } }] };
    await expect(editsUsing(api({ a: typed }), job)).resolves.toBe(0);
    await expect(editsUsing(api({ a: stem }), job)).resolves.toBe(1);
});
test('reads no further batches once the deadline has passed', async () => {
    jest.useFakeTimers();
    const waiting: (() => void)[] = [];
    let reads = 0;
    const slow = { request: async (path: string) => {
        if (path === '/api/v1/workspaces') return { workspaces: [{ id: 'w1', name: 'Studio', is_default: true }] };
        if (path.startsWith('/api/v1/projects?')) return { projects: Array.from({ length: 12 }, (_, index) => project(`p${index}`)) };
        reads++;
        await new Promise<void>(resolve => waiting.push(resolve));
        return { document: {} };
    } } as never;
    const result = editsUsing(slow, job);
    await jest.advanceTimersByTimeAsync(4000);
    await expect(result).resolves.toBeNull();
    waiting.forEach(resolve => resolve());
    await jest.advanceTimersByTimeAsync(0);
    expect(reads).toBe(5);
    jest.useRealTimers();
});
test('does not say none when an edit has older versions that could use the creation', async () => {
    const saved = (revision: number, document: unknown) => ({ request: async (path: string) => {
        if (path === '/api/v1/workspaces') return { workspaces: [{ id: 'w1', name: 'Studio', is_default: true }] };
        if (path.startsWith('/api/v1/projects?')) return { projects: [project('a')] };
        return { revision, document };
    } }) as never;
    await expect(editsUsing(saved(3, {}), job)).resolves.toBeNull();
    await expect(editsUsing(saved(3, uses), job)).resolves.toBe(1);
});

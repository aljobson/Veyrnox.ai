import { createPreviewQueue } from '../src/lib/previewQueue';

const LIMIT = 2;

test('only the first previews start; the rest wait for a free place, in order', () => {
    const queue = createPreviewQueue(LIMIT);
    const started: string[] = [];
    const join = (id: string) => queue.join(() => started.push(id));
    const leaveA = join('a');
    join('b');
    join('c');
    join('d');
    expect(started).toEqual(['a', 'b']);
    leaveA();
    expect(started).toEqual(['a', 'b', 'c']);
});

test('leaving twice frees one place only', () => {
    const queue = createPreviewQueue(1);
    const started: string[] = [];
    const leaveA = queue.join(() => started.push('a'));
    queue.join(() => started.push('b'));
    queue.join(() => started.push('c'));
    leaveA();
    leaveA();
    expect(started).toEqual(['a', 'b']);
});

test('a preview that leaves while waiting never starts', () => {
    const queue = createPreviewQueue(1);
    const started: string[] = [];
    const leaveA = queue.join(() => started.push('a'));
    const leaveB = queue.join(() => started.push('b'));
    queue.join(() => started.push('c'));
    leaveB();
    leaveA();
    expect(started).toEqual(['a', 'c']);
});

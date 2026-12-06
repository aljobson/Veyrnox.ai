import { copyKindForGoal, copyKindForJob } from '../src/lib/goalCopy';

test.each([
    ['image', 'image'], ['video', 'video'], ['audio', 'audio'],
    ['edit', null], ['publish', null], ['unsure', null], ['skipped', null], [null, null],
] as const)('first goal %s reads as copy kind %s', (goal, kind) => {
    expect(copyKindForGoal(goal)).toBe(kind);
});

test.each([
    ['video', 'video'], ['audio', 'audio'], ['speech', 'audio'], ['music', 'audio'], ['sound', 'audio'], ['image', 'image'],
    ['edit', null], ['', null], [null, null], [undefined, null], ['VIDEO', null],
] as const)('job kind %s reads as copy kind %s', (job, kind) => {
    expect(copyKindForJob(job)).toBe(kind);
});

import { createGenerationEta, generationEtaProps } from '../src/lib/generationEtaActivity';
import { t } from '../src/lib/i18n';

test('the countdown is generic and runs from the start to the usual finish time', () => {
    const value = generationEtaProps(1_000_000, 120_000);
    expect(value).toMatchObject({ startMs: 1_000_000, endMs: 1_120_000, settled: 'running' });
    expect(JSON.stringify(value)).not.toMatch(/prompt|model|job[_ -]?id|account|seedance/i);
});

test('a very short estimate still gives a countdown that can be read', () => {
    expect(generationEtaProps(0, 1).endMs).toBe(10_000);
});

test('one activity is started, then updated for the next creation, and ended only by its own job', async () => {
    const instance = { update: jest.fn().mockResolvedValue(undefined), end: jest.fn().mockResolvedValue(undefined) };
    const factory = { getInstances: jest.fn().mockReturnValueOnce([]).mockReturnValue([instance]), start: jest.fn().mockReturnValue(instance) };
    const eta = createGenerationEta(factory);
    await eta.start('job-a', 'seedance-2.0-fast', 5_000);
    expect(factory.start).toHaveBeenCalledWith(expect.objectContaining({ endMs: 125_000 }), expect.any(String), expect.any(Date));
    await eta.start('job-b', 'seedance-2.0-fast', 6_000);
    expect(instance.update).toHaveBeenCalledTimes(1);
    await eta.end('job-a', 'succeeded');
    expect(instance.end).not.toHaveBeenCalled();
    await eta.end('job-b', 'succeeded');
    expect(instance.end).toHaveBeenCalledWith('default', expect.objectContaining({ settled: 'done' }), expect.any(Date));
});

test('a failed job ends the activity as not finished', async () => {
    const instance = { update: jest.fn(), end: jest.fn().mockResolvedValue(undefined) };
    const factory = { getInstances: jest.fn().mockReturnValue([instance]), start: jest.fn() };
    const eta = createGenerationEta(factory);
    await eta.start('job-a', 'x', 0);
    await eta.end('job-a', 'failed');
    // The activity ends on the job state alone, which does not say whether the credits are back.
    expect(instance.end).toHaveBeenCalledWith('default', expect.objectContaining({ settled: 'failed', caption: t('job.failedPlain') }), expect.any(Date));
});

test('without the native module nothing happens and nothing throws', async () => {
    const eta = createGenerationEta(null);
    await expect(eta.start('job-a', 'x')).resolves.toBeUndefined();
    await expect(eta.end('job-a', 'succeeded')).resolves.toBeUndefined();
});

test('a Live Activity error never fails a creation', async () => {
    const factory = { getInstances: jest.fn().mockImplementation(() => { throw new Error('activities disabled'); }), start: jest.fn() };
    await expect(createGenerationEta(factory).start('job-a', 'x')).resolves.toBeUndefined();
});

test('after a restart the leftover activity is still ended when a job settles', async () => {
    const instance = { update: jest.fn(), end: jest.fn().mockResolvedValue(undefined) };
    const factory = { getInstances: jest.fn().mockReturnValue([instance]), start: jest.fn() };
    await createGenerationEta(factory).end('job-a', 'succeeded');
    expect(instance.end).toHaveBeenCalledWith('default', expect.objectContaining({ settled: 'done' }), expect.any(Date));
});

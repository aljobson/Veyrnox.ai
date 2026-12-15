import { createTakeFiles } from '../src/lib/beatNative/takeFiles';
import { configureBeatTakeStorage, putBeatTake, appendBeatTake, loadBeatTake, hydrateBeatTakes, pendingBeatTakes, discardBeatTakes, beatTakeBytes, removeUnusedTake } from '../src/lib/beatNative/takeShared';
import type { BeatDoc } from '../src/lib/beatNative/doc';
import { takeIO, takeRow } from './beatNativeTakeFixtures';
test('whole takes, little-endian samples, checkpoints and lifecycle rows round trip', async () => {
    const io = takeIO(), adapter = createTakeFiles(io), row = takeRow(); configureBeatTakeStorage(adapter);
    await putBeatTake(row); expect(new DataView(io.data.get([...io.data.keys()].find(n => n.endsWith('.f32'))!)!.buffer).getFloat32(0, true)).toBe(0.25);
    const chunk = takeRow('take-2'); await appendBeatTake(chunk, 0); await appendBeatTake(chunk, 1000);
    configureBeatTakeStorage(createTakeFiles(io)); await hydrateBeatTakes();
    expect((await loadBeatTake(row.id))?.samples).toEqual(row.samples);
    expect((await loadBeatTake(chunk.id))?.samples.length).toBe(2000);
    expect(pendingBeatTakes(row.beatId)).toHaveLength(2); await discardBeatTakes([row.id]); expect(pendingBeatTakes(row.beatId)).toHaveLength(1);
    await expect(adapter.get('../escape')).rejects.toThrow('invalid_take_id');
    await expect(adapter.putChunk({ ...row, id: 'take-1:../x', takeId: row.id, offset: -1 })).rejects.toThrow();
});
test.each([1, 2, 3, 4, 5, 6, 7, 8, 9])('interruption at replacement operation %i retains readable checkpoint data', async step => {
    const io = takeIO(), adapter = createTakeFiles(io), row = takeRow(); configureBeatTakeStorage(adapter); await appendBeatTake(row, 0);
    io.interrupt(step); try { await appendBeatTake(row, 1000); } catch { /* Simulated process kill. */ }
    io.resume(); configureBeatTakeStorage(createTakeFiles(io)); await hydrateBeatTakes();
    expect(pendingBeatTakes(row.beatId)).toHaveLength(1);
    const loaded = await loadBeatTake(row.id); expect(loaded?.samples.slice(0, 1000)).toEqual(row.samples);
    expect([1000, 2000]).toContain(loaded?.samples.length);
});
test('a published manifest recovers the gap before putState, while incomplete first writes are not published', async () => {
    const io = takeIO(), adapter = createTakeFiles(io), row = takeRow(); await adapter.put(row);
    configureBeatTakeStorage(createTakeFiles(io)); await hydrateBeatTakes(); expect(pendingBeatTakes(row.beatId)).toHaveLength(1); expect(await loadBeatTake(row.id)).not.toBeNull();
    const empty = takeIO(); empty.interrupt(2); await expect(createTakeFiles(empty).put(takeRow('new'))).rejects.toThrow();
    empty.resume(); expect(await createTakeFiles(empty).listState()).toEqual([]);
});

test.each([1, 2, 3, 4, 5, 6])('whole-file replacement interruption %i retains a matching audio/metadata pair', async step => {
    const io = takeIO(), adapter = createTakeFiles(io), row = takeRow(); await adapter.put(row); await adapter.putState(row);
    io.interrupt(step); try { await adapter.put({ ...row, samples: new Float32Array(500).fill(0.5), length: 500 }); } catch { /* Simulated process kill. */ }
    io.resume(); const reopened = createTakeFiles(io), loaded = await reopened.get(row.id);
    expect([500, 1000]).toContain(loaded?.samples.length); expect(loaded?.samples[0]).toBe(loaded?.samples.length === 500 ? 0.5 : 0.25);
    expect(await reopened.listState()).toHaveLength(1);
});

test('startup skips malformed manifests, cleans temporary files once, and checkpoints avoid directory scans', async () => {
    const io = takeIO(); const remove = jest.fn(async (name: string) => { io.data.delete(name); });
    const initial = createTakeFiles(io), row = takeRow(); await initial.put(row); await initial.putState(row);
    io.data.set('damaged.whole.json', new TextEncoder().encode('{bad json'));
    io.data.set('invalid.whole.json', new TextEncoder().encode(JSON.stringify({ id: '../escape', sampleRate: 1000, length: 10, audioVersion: 'bad' })));
    io.data.set('damaged.state.json', new TextEncoder().encode('{bad json'));
    io.data.set('unfinished.whole.f32.tmp', new Uint8Array([1]));
    const list = jest.fn(io.list), read = jest.fn(io.read), adapter = createTakeFiles({ ...io, list, read, remove });
    expect((await adapter.listState()).map(r => r.id)).toEqual([row.id]);
    expect(io.data.has('unfinished.whole.f32.tmp')).toBe(false);
    expect((await adapter.get(row.id))?.samples).toEqual(row.samples);
    list.mockClear(); read.mockClear();
    await adapter.putChunk({ ...row, id: `${row.id}:1000`, takeId: row.id, offset: 1000 });
    await adapter.putState({ ...row, length: 2000 });
    expect(list).not.toHaveBeenCalled(); expect(read.mock.calls.some(([name]) => name.startsWith('damaged'))).toBe(false);
    expect(await adapter.listChunksFor(row.id)).toHaveLength(1);
});

test('a sound that its song refused leaves the phone, the others stay', async () => {
    const io = takeIO(); const remove = async (name: string) => { io.data.delete(name); };
    configureBeatTakeStorage(createTakeFiles({ ...io, remove }));
    const keep = { ...takeRow('keep'), state: 'committed' as const }, refused = { ...takeRow('refused'), state: 'committed' as const };
    await putBeatTake(keep); await putBeatTake(refused); const both = beatTakeBytes();
    const song = { id: keep.beatId, assets: { a: { source: 'take', ref: 'keep' } } } as unknown as BeatDoc;
    await removeUnusedTake('keep', keep.beatId, song);
    await removeUnusedTake('refused', refused.beatId, song);
    expect([...io.data.keys()].some(name => name.startsWith('refused.'))).toBe(false);
    expect(beatTakeBytes()).toBe(both / 2); expect(await loadBeatTake('refused')).toBeNull();
    configureBeatTakeStorage(createTakeFiles({ ...io, remove })); await hydrateBeatTakes();
    expect((await loadBeatTake('keep'))?.samples).toEqual(keep.samples); expect(await loadBeatTake('refused')).toBeNull();
});

test('part of a larger array is written as exactly that part', async () => {
    const io = takeIO(), adapter = createTakeFiles(io), all = Float32Array.from([9, 1, 2, 3, 9]);
    await adapter.put({ ...takeRow('part'), samples: all.subarray(1, 4), length: 3 });
    expect([...(await adapter.get('part'))!.samples]).toEqual([1, 2, 3]);
});

test('aborted manifest publish removes temporary and orphan audio files', async () => {
    const io = takeIO();
    const remove = async (name: string) => { io.data.delete(name); };
    const adapter = createTakeFiles({ ...io, remove }, 'account-a');
    let checks = 0;
    await expect(adapter.put(takeRow('aborted'), () => {
        if (++checks >= 3) throw new Error('account_changed');
    })).rejects.toThrow('account_changed');
    expect([...io.data.keys()]).toEqual([]);
});

test('failed final manifest move rolls back .pending before removing new audio and keeps prior take intact', async () => {
    const io = takeIO(), adapter = createTakeFiles(io), row = takeRow();
    await adapter.put(row); await adapter.putState(row);
    const removedOrder: string[] = [];
    const trackedRemove = async (name: string) => { removedOrder.push(name); await io.remove!(name); };
    const tracked = createTakeFiles({ ...io, remove: trackedRemove });

    io.interrupt(6);
    await expect(tracked.put({ ...row, samples: new Float32Array(500).fill(0.5), length: 500 })).rejects.toThrow('interrupted');
    io.resume();

    // `.pending` manifest was rolled back before removing the new `.f32` audio.
    const pendingIdx = removedOrder.findIndex(name => name.endsWith('.whole.json.pending'));
    const audioIdx = removedOrder.findIndex(name => name.endsWith('.f32'));
    expect(pendingIdx).toBeGreaterThanOrEqual(0);
    expect(audioIdx).toBeGreaterThan(pendingIdx);
    expect([...io.data.keys()].some(name => name.endsWith('.pending'))).toBe(false);

    const reopened = createTakeFiles(io), loaded = await reopened.get(row.id);
    expect(loaded?.samples.length).toBe(1000);
    expect(loaded?.samples[0]).toBe(0.25);
});

test('failed final manifest move preserves new audio when .pending rollback fails so recovery stays intact', async () => {
    const io = takeIO(), adapter = createTakeFiles(io), row = takeRow();
    await adapter.put(row); await adapter.putState(row);
    const failingPendingRemove = async (name: string) => {
        if (name.endsWith('.whole.json.pending')) throw new Error('remove_blocked');
        await io.remove!(name);
    };
    const tracked = createTakeFiles({ ...io, remove: failingPendingRemove });

    io.interrupt(6);
    await expect(tracked.put({ ...row, samples: new Float32Array(500).fill(0.5), length: 500 })).rejects.toThrow('interrupted');
    io.resume();

    expect([...io.data.keys()].some(name => name.endsWith('.whole.json.pending'))).toBe(true);
    const reopened = createTakeFiles(io), loaded = await reopened.get(row.id);
    expect(loaded?.samples.length).toBe(500);
    expect(loaded?.samples[0]).toBe(0.5);
});

import { Directory, File, Paths } from 'expo-file-system';
import type { AudioTake, BeatTakeStorage, TakeChunk, TakeRow } from './takeShared';

export interface TakeFileIO {
    list(): Promise<string[]>;
    read(name: string): Promise<Uint8Array | null>;
    write(name: string, bytes: Uint8Array): Promise<void>;
    remove?(name: string): Promise<void>;
    move(from: string, to: string): Promise<void>;
}
const validId = (id: string) => {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error('invalid_take_id');
    return id;
};
const validName = (name: string) => {
    if (!/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(name) || name.length > 256) throw new Error('invalid_take_filename');
    return name;
};
const accountTakeDirectory = (owner: string) => new Directory(Paths.document, 'beat-takes', 'accounts', validId(owner));
const takeIOAt = (directory: () => Directory): TakeFileIO => {
    const root = () => { const dir = directory(); dir.create({ intermediates: true, idempotent: true }); return dir; };
    const file = (name: string) => new File(root(), validName(name));
    return {
        async list() { return root().list().filter(e => e instanceof File).map(e => e.name); },
        async read(name) { const f = file(name); return f.exists ? f.bytes() : null; },
        async write(name, bytes) { file(name).write(bytes); },
        async remove(name) { const f = file(name); if (f.exists) f.delete(); },
        async move(from, to) { file(from).move(file(to), { overwrite: true }); },
    };
};
export const nativeTakeIO = (owner: string): TakeFileIO => takeIOAt(() => accountTakeDirectory(owner));
/** Takes directly under Documents/beat-takes predate owner stamps. Only legacyMigration.ts may open them. */
export const legacyTakeIO = (): TakeFileIO => takeIOAt(() => new Directory(Paths.document, 'beat-takes'));
export function eraseAccountTakes(owner: string) {
    const dir = accountTakeDirectory(owner);
    if (dir.exists) dir.delete();
}
/** With nobody signed in there is nothing to read and nowhere to write. */
export const noAccountTakeIO: TakeFileIO = {
    list: async () => [], read: async () => null,
    write: async () => { throw new Error('account_required'); },
    move: async () => { throw new Error('account_required'); },
};
export const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
export const parseBytes = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));
// One queue per adapter serializes promotion with replacement, including startup reads.
export function createTakeFiles(io: TakeFileIO, owner?: string): BeatTakeStorage {
    const stamped = <T extends object>(row: T) => owner ? { ...row, owner } : row;
    const owned = (row: { owner?: unknown }) => !owner || row.owner === owner;
    let pending = Promise.resolve<unknown>(undefined);
    const serial = <T>(work: () => Promise<T>): Promise<T> => {
        const next = pending.catch(() => undefined).then(work); pending = next; return next;
    };
    let initialized = false;
    async function promote() {
        if (initialized) return;
        for (const name of await io.list()) {
            try { validName(name); } catch { continue; }
            if (name.endsWith('.tmp')) await io.remove?.(name);
            else if (name.endsWith('.pending')) await io.move(name, name.slice(0, -8));
        }
        if (io.remove) {
            const names = await io.list(), used = new Set<string>(), damaged = new Set<string>();
            for (const name of names.filter(n => /\.(whole|chunk\.\d+)\.json$/.test(n))) {
                const stem = name.slice(0, -5), bytes = await io.read(name);
                try { if (bytes) used.add(audioName(stem, parseBytes(bytes).audioVersion)); }
                catch { damaged.add(stem); } // Preserve audio belonging to an unreadable manifest.
            }
            for (const name of names) {
                const match = /^(.*\.(?:whole|chunk\.\d+))\.[a-f0-9-]{36}\.f32$/.exec(name);
                if (match && !damaged.has(match[1]) && !used.has(name)) await io.remove(name);
            }
        }
        initialized = true;
    }
    const audioName = (stem: string, version: unknown) => {
        if (typeof version !== 'string' || !/^[a-f0-9-]{36}$/.test(version)) throw new Error('invalid_audio_version');
        return `${stem}.${version}.f32`;
    };
    async function publish(name: string, bytes: Uint8Array, check: () => void) {
        validName(name); check();
        await io.write(name + '.tmp', bytes);
        let pendingCreated = false;
        try {
            check();
            await io.move(name + '.tmp', name + '.pending');
            pendingCreated = true;
            await io.move(name + '.pending', name);
        } catch (error) {
            await io.remove?.(name + '.tmp').catch(() => undefined);
            if (pendingCreated) await io.remove?.(name + '.pending').catch(() => undefined);
            throw error;
        }
    }
    async function manifestReferencesAudio(stem: string, audioVersion: string): Promise<boolean> {
        for (const candidate of [stem + '.json.pending', stem + '.json']) {
            let existing: Uint8Array | null;
            try { existing = await io.read(candidate); } catch { return true; }
            if (!existing) continue;
            try { if (parseBytes(existing).audioVersion === audioVersion) return true; } catch { return true; }
        }
        return false;
    }
    async function readRow(name: string): Promise<TakeRow | null> {
        const bytes = await io.read(name);
        if (!bytes) return null;
        try {
            const row = parseBytes(bytes) as TakeRow & { owner?: unknown };
            if (!owned(row)) return null;
            validId(row.id);
            if (!(row.sampleRate > 0 && Number.isSafeInteger(row.length) && row.length > 0 && row.length * 4 <= 1_000_000_000)) return null;
            return row;
        } catch { return null; }
    }
    async function writeAudio(row: AudioTake | TakeChunk, stem: string, check: () => void) {
        if (!(row.samples instanceof Float32Array) || !row.samples.length || row.samples.byteLength > 1_000_000_000) throw new Error('invalid_take_audio');
        // Phones keep floats in the order of the file (little-endian), so a long sound is written without a second copy.
        const bytes = new Uint8Array(row.samples.buffer, row.samples.byteOffset, row.samples.byteLength);
        const { samples, ...meta } = row;
        const previousBytes = await io.read(stem + '.json');
        const previous = previousBytes ? parseBytes(previousBytes).audioVersion : null;
        const audioVersion = crypto.randomUUID();
        // Audio must be durable before publishing its manifest. A previous manifest stays usable
        // if a new write dies before .pending; incomplete .tmp files are never promoted.
        const versionedAudio = audioName(stem, audioVersion);
        await publish(versionedAudio, bytes, check);
        try {
            await publish(stem + '.json', jsonBytes(stamped({ ...meta, length: samples.length, audioVersion })), check);
        } catch (error) {
            if (io.remove && !await manifestReferencesAudio(stem, audioVersion)) {
                await io.remove(versionedAudio).catch(() => undefined);
            }
            throw error;
        }
        if (previous) await io.remove?.(audioName(stem, previous));
        return true;
    }
    async function readAudio(stem: string): Promise<AudioTake | null> {
        const bytes = await io.read(stem + '.json'); if (!bytes) return null;
        const meta = parseBytes(bytes) as AudioTake & { audioVersion: string; owner?: unknown };
        if (!owned(meta)) return null;
        if (!Number.isSafeInteger(meta.length) || meta.length <= 0 || meta.length * 4 > 1_000_000_000 || !(meta.sampleRate > 0)) throw new Error('invalid_take_metadata');
        const raw = await io.read(audioName(stem, meta.audioVersion));
        if (!raw || raw.length % 4 || raw.length < meta.length * 4) throw new Error('invalid_take_audio');
        const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), samples = new Float32Array(meta.length);
        for (let i = 0; i < samples.length; i++) samples[i] = view.getFloat32(i * 4, true);
        return { ...meta, samples };
    }
    return {
        listState: () => serial(async () => {
            await promote(); const rows = new Map<string, TakeRow>(); const names = await io.list();
            // Manifests close the gap between publishing audio and the shared store's putState.
            for (const name of names.filter(n => /\.(whole|chunk\.\d+)\.json$/.test(n))) {
                const bytes = await io.read(name); if (!bytes) continue;
                try {
                    const row = parseBytes(bytes) as TakeChunk & { owner?: unknown };
                    if (!owned(row)) continue;
                    const id = validId(row.takeId ?? row.id), length = (row.offset ?? 0) + row.length;
                    if (!(row.sampleRate > 0 && Number.isSafeInteger(length) && length > 0 && length * 4 <= 1_000_000_000)) continue;
                    if (name !== `${id}.${row.takeId ? `chunk.${row.offset}` : 'whole'}.json`) continue;
                    audioName(name.slice(0, -5), (row as TakeChunk & { audioVersion: string }).audioVersion);
                    if (length > (rows.get(id)?.length ?? 0)) rows.set(id, { ...row, id, length });
                } catch { /* A damaged take must not prevent loading the other takes. */ }
            }
            for (const name of names.filter(n => n.endsWith('.state.json'))) {
                const row = await readRow(name);
                if (row && name === `${row.id}.state.json`) rows.set(row.id, { ...row, length: Math.max(row.length, rows.get(row.id)?.length ?? 0) });
            }
            return [...rows.values()];
        }),
        putState: (row, check = () => {}) => serial(async () => { await promote(); await publish(`${validId(row.id)}.state.json`, jsonBytes(stamped(row)), check); return true; }),
        get: id => serial(async () => { await promote(); return readAudio(`${validId(id)}.whole`); }),
        put: (row, check = () => {}) => serial(async () => { await promote(); return writeAudio(row, `${validId(row.id)}.whole`, check); }),
        remove: id => serial(async () => {
            await promote();
            if (!io.remove) return;
            const stem = `${validId(id)}.whole`, names = await io.list();
            // Records first. Sound without a record is cleared at the next start, a record without sound would be a broken take.
            for (const name of [
                `${id}.state.json`, `${id}.state.json.pending`, `${id}.state.json.tmp`,
                `${stem}.json`, `${stem}.json.pending`, `${stem}.json.tmp`,
            ]) if (names.includes(name)) await io.remove(name);
            for (const name of names) if (name.startsWith(`${stem}.`) && /\.f32(?:\.(?:pending|tmp))?$/.test(name)) await io.remove(name);
        }),
        listChunksFor: id => serial(async () => {
            validId(id); await promote(); const rows: TakeChunk[] = [];
            for (const name of await io.list()) if (name.startsWith(`${id}.chunk.`) && /^\d+\.json$/.test(name.slice(`${id}.chunk.`.length))) {
                const row = await readAudio(name.slice(0, -5)) as TakeChunk | null;
                if (row && row.takeId === id && Number.isSafeInteger(row.offset) && row.offset >= 0) rows.push(row);
            }
            return rows.sort((a, b) => a.offset - b.offset);
        }),
        putChunk: (row, check = () => {}) => serial(async () => {
            const id = validId(row.takeId);
            if (!Number.isSafeInteger(row.offset) || row.offset < 0 || row.id !== `${id}:${row.offset}`) throw new Error('invalid_chunk');
            await promote(); return writeAudio(row, `${id}.chunk.${row.offset}`, check);
        }),
    };
}

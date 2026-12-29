import { randomUUID } from 'node:crypto';
import { parsePlaylistCreate, parsePlaylistPatch } from '../../../lib/musicPlaylists.js';

// The local mock serves one demo account. Keep edits until the server exits.
const playlists = new Map();
const receipts = new Map();
const base = '/api/v1/music/playlists';
const error = (status, code) => ({ status, body: { error: code } });

export function mockPlaylists(method, path, body, songs) {
    const byId = new Map(songs.map(song => [song.id, song]));
    const view = ({ songIds, ...playlist }) => ({
        ...playlist,
        songs: songIds.filter(id => byId.has(id)).map((id, index) => {
            const song = byId.get(id);
            return { id, title: song.title, version_id: song.version_id, position: index + 1,
                audio_url: `/api/v1/jobs/${song.job_id}/asset` };
        }),
    });
    if (method === 'GET' && path === base) {
        const rows = [...playlists.values()].reverse().sort((a, b) => Number(b.pinned) - Number(a.pinned));
        return { status: 200, body: { playlists: rows.map(view) } };
    }

    const create = method === 'POST' && path === base;
    if (!create && (method !== 'PATCH' || path === base)) return error(404, 'not_found');
    const input = create ? parsePlaylistCreate(body) : parsePlaylistPatch(body);
    if (!input.ok) return error(400, input.error);
    const signature = JSON.stringify([path, input]);
    const replay = receipts.get(input.idempotencyKey);
    if (replay) {
        if (replay.signature !== signature) return error(409, 'idempotency_conflict');
        return { status: 200, body: { ...replay.result, idempotent: true } };
    }

    let result;
    if (create) {
        const row = { id: randomUUID(), title: input.title, pinned: false, revision: 1,
            created_at: new Date().toISOString(), songIds: [] };
        playlists.set(row.id, row);
        result = { playlist: view(row) };
    } else {
        const row = playlists.get(path.slice(base.length + 1));
        if (!row) return error(404, 'not_found');
        if (row.revision !== input.expectedRevision) return error(409, 'revision_conflict');
        if (input.action === 'replace') {
            if (new Set(input.songIds).size !== input.songIds.length || input.songIds.some(id => !byId.has(id))) {
                return error(400, 'invalid_songs');
            }
            row.songIds = input.songIds;
        } else {
            row.pinned = input.pinned;
        }
        row.revision++;
        result = { revision: row.revision, idempotent: false };
    }
    receipts.set(input.idempotencyKey, { signature, result });
    return { status: create ? 201 : 200, body: result };
}

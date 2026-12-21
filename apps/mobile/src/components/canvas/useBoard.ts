import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { userDocStorage, getCacheUser } from '../../lib/appCache';
import { type Board, type Tile } from '../../lib/canvasV2';
import { parseCanvasV2 } from '../../lib/canvasV2Graph.mjs';
import { CANVAS_V2_EXAMPLE_ASSETS } from '../../lib/canvasV2Examples.mjs';
import { example } from '../../lib/canvasExample';
import { mediaApi } from '../../lib/media';

type Doc = { owner: string; board: Board; saved: Tile[] };
const parse = (raw: unknown) => parseCanvasV2(raw, { allowList: CANVAS_V2_EXAMPLE_ASSETS });
let writes = Promise.resolve();
export function useBoard(owner: string, focused: boolean) {
    const key = 'veyrnox:canvas:v2:' + owner;
    const { api } = useAuth();
    const [doc, show] = useState<Doc>(),
        [error, say] = useState(''),
        [attempt, retry] = useState(0);
    const current = useRef<Doc | undefined>(undefined);
    useEffect(() => {
        let live = true;
        writes
            .then(() => userDocStorage.get(key))
            .then((raw) => {
                if (!live) return;
                const value = raw ? JSON.parse(raw) : null;
                const board = value?.owner === owner ? parse(value.board) : !raw ? example() : null;
                if (!board) throw Error();
                const saved = parse({ ...board, nodes: value?.saved, edges: [] })?.nodes ?? [];
                current.current = { owner, board, saved };
                show(current.current);
                say('');
            })
            .catch(() => {
                if (live) say('Could not open this Canvas. Your saved copy is unchanged.');
            });
        return () => {
            live = false;
        };
    }, [key, owner, attempt]);
    const update = useCallback(
        (change: (d: Doc) => Doc) => {
            if (!current.current || getCacheUser() !== owner) return Promise.resolve();
            const next = change(current.current);
            next.board = { ...next.board, updatedAt: Date.now() };
            current.current = next;
            show(next);
            const write = writes.then(async () => {
                if (getCacheUser() !== owner) throw Error();
                await userDocStorage.set(key, JSON.stringify(next));
            });
            writes = write.then(
                () => say(''),
                () => say('Could not save locally. Check device storage.'),
            );
            return write;
        },
        [key, owner],
    );
    const edit = useCallback((change: (b: Board) => Board) => update((d) => ({ ...d, board: change(d.board) })), [update]);
    const patch = useCallback(
        (id: string, part: Partial<Tile>) =>
            edit((b) => ({ ...b, nodes: b.nodes.map((n) => (n.id === id ? { ...n, ...part } : n)) })),
        [edit],
    );
    const pending = JSON.stringify(
        doc?.board.nodes
            .filter((n) => n.run?.jobId && ['running', 'queued'].includes(n.run.state))
            .map((n) => [n.id, n.run?.jobId, n.type]) ?? [],
    );
    useEffect(() => {
        if (!focused) return;
        let live = true;
        const timers = new Set<ReturnType<typeof setTimeout>>();
        for (const [id, jobId, kind] of JSON.parse(pending)) {
            async function poll(delay: number) {
                if (!live || getCacheUser() !== owner) return;
                try {
                    const job = await mediaApi(api).getJob(jobId);
                    if (!live) return;
                    const n = current.current?.board.nodes.find((n) => n.id === id);
                    if (n?.run?.jobId !== jobId) return;
                    const state = job.state === 'succeeded' ? 'done' : job.state;
                    if (n?.run?.state !== state)
                        void patch(id, {
                            run: { ...n?.run, state },
                            ...(state === 'done' ? { media: { kind: job.output_kind ?? kind, jobId } } : {}),
                        });
                    if (state === 'done' || state === 'failed') return;
                } catch {
                    /* A missed read never resubmits a paid job. */
                }
                if (live) {
                    const timer = setTimeout(() => {
                        timers.delete(timer);
                        void poll(Math.min(15000, delay * 1.5));
                    }, delay);
                    timers.add(timer);
                }
            }
            void poll(2000);
        }
        return () => {
            live = false;
            timers.forEach(clearTimeout);
        };
    }, [api, focused, owner, patch, pending]);
    return { doc, edit, update, patch, error, retry: () => retry((a) => a + 1) };
}

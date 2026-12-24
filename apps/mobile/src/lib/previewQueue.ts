// How many template previews may load at the same time. The rest wait for one of these to be ready, so on a phone
// network the first tiles get the bandwidth and start, instead of every tile on screen loading slowly together.
const LOADING_AT_ONCE = 2;

// A preview that is still not ready after this long gives its place to the next one. It keeps loading.
export const STALL_MS = 8_000;

export interface PreviewQueue {
    /** Calls `start` when there is a free place, now or later. The returned function gives the place up; calling it again does nothing. */
    join(start: () => void): () => void;
}

export function createPreviewQueue(limit: number): PreviewQueue {
    let loading: ReadonlySet<symbol> = new Set();
    let waiting: readonly { readonly id: symbol; start(): void }[] = [];
    const fill = () => {
        while (loading.size < limit && waiting.length > 0) {
            const [next, ...rest] = waiting;
            waiting = rest;
            loading = new Set([...loading, next.id]);
            next.start();
        }
    };
    return {
        join(start) {
            const id = Symbol('preview');
            waiting = [...waiting, { id, start }];
            fill();
            return () => {
                waiting = waiting.filter((entry) => entry.id !== id);
                loading = new Set([...loading].filter((entry) => entry !== id));
                fill();
            };
        },
    };
}

export const previewQueue = createPreviewQueue(LOADING_AT_ONCE);

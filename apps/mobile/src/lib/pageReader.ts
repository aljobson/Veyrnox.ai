/** One page of a list, and where the next one starts. */
export interface Page<T, C> { readonly rows: readonly T[]; readonly next: C | null }
type Read<T, C, P extends Page<T, C>> = (cursor: C | null) => Promise<P>;
export interface Shown<T, P> { readonly rows: T[]; readonly page: P; readonly hasMore: boolean }

/**
 * A list read page by page. Only the newest read may change it: a read that was overtaken answers null.
 * A reload reads as many pages as were shown, so coming back to a list keeps the place.
 * `read` stands for the filters: a different function starts again from the first page.
 */
export function createPageReader<T, C, P extends Page<T, C>>(key: (row: T) => string) {
    let current: Read<T, C, P> | null = null;
    let rows: T[] = [], next: C | null = null, pages = 1, wanted = 1, turn = 0;
    let busy: 'reload' | 'more' | null = null;

    const join = (shown: readonly T[], page: P): T[] => {
        const seen = new Set(shown.map(key));
        return [...shown, ...page.rows.filter((row) => !seen.has(key(row)))];
    };

    async function run(read: Read<T, C, P>, kind: 'reload' | 'more', from: T[], start: C | null, count: number): Promise<Shown<T, P> | null> {
        const mine = ++turn;
        busy = kind;
        try {
            let all = from, cursor = start, done = 0, page: P;
            do {
                page = await read(cursor);
                if (mine !== turn) return null;
                const grown = join(all, page);
                // A page with nothing new ends the list, even if the server ignored the cursor.
                cursor = grown.length > all.length ? page.next : null;
                all = grown;
                done++;
            } while (cursor !== null && done < count);
            rows = all; next = cursor; pages = kind === 'more' ? pages + 1 : done;
            return { rows, page, hasMore: next !== null };
        } catch (err) {
            if (mine !== turn) return null;
            throw err;
        } finally {
            if (mine === turn) busy = null;
        }
    }

    function reload(read: Read<T, C, P>) {
        if (read !== current) { current = read; rows = []; next = null; pages = 1; }
        wanted = pages;
        return run(read, 'reload', [], null, wanted);
    }

    async function more(read: Read<T, C, P>) {
        if (read !== current || next === null || busy === 'more') return null;
        if (busy !== 'reload') return run(read, 'more', rows, next, 1);
        // The list is being read again: ask that for one page further instead of adding to the old rows.
        if (wanted > pages) return null;
        wanted = pages + 1;
        return run(read, 'reload', [], null, wanted);
    }

    /** Ignore whatever is still being read. */
    function cancel() { turn++; busy = null; }

    return { reload, more, cancel };
}

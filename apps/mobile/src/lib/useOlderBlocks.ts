import { useEffect, useRef, useState } from 'react';
import type { Measuring } from './useLibraryShapes';

/** How many more creations each scroll to the end brings. */
export const OLDER_BLOCK = 20;
/** The most the server sends in one read (GET /api/v1/jobs). */
export const OLDER_PAGE_SIZE = 50;
/** Reads one block may take. A filter that matches little stops here and waits to be asked. */
export const OLDER_PAGES_PER_BLOCK = 20;

type Block = { readonly key: string; readonly want: number; readonly pages: number; readonly failed: boolean };
const firstBlock = (key: string): Block => ({ key, want: OLDER_BLOCK, pages: 0, failed: false });

interface OlderSource {
    /** Names the account and the filters. A change starts again at the first block. */
    readonly listKey: string;
    /** Loaded creations that match the filters. */
    readonly count: number;
    readonly hasOlder: boolean;
    readonly enabled: boolean;
    /** Whether the matching creation at this place is on screen. */
    readonly isOnScreen: (index: number) => boolean;
    /** A filter on shape: while loaded videos are being measured, the count can still grow without a read. */
    readonly measuring: () => Measuring;
    readonly readPage: () => Promise<void>;
}

/**
 * The Library filters on the phone, so a page of older creations can hold none that match. This reads on, one page
 * at a time, until there is another block to show.
 */
export function useOlderBlocks({ listKey, count, hasOlder, enabled, isOnScreen, measuring, readPage }: OlderSource) {
    const [stored, setBlock] = useState(() => firstBlock(listKey));
    const [loading, setLoading] = useState(false);
    const reading = useRef(false);
    const block = stored.key === listKey ? stored : firstBlock(listKey);
    if (block !== stored) setBlock(block);
    const filled = count >= block.want;
    const short = hasOlder && !filled && !block.failed && block.pages < OLDER_PAGES_PER_BLOCK;
    const hasMore = hasOlder || count > block.want;
    const more = () => setBlock({ ...firstBlock(listKey), want: Math.min(count, block.want) + OLDER_BLOCK });
    // Only a full block answers a scroll: one that stopped short has failed or given up, and its button says so.
    const onEndReached = () => { if (filled && hasMore) more(); };

    useEffect(() => {
        if (!enabled || !short || reading.current) return;
        const measured = measuring();
        // Videos that cannot be measured cannot match, so reading more of them would find nothing.
        if (measured === 'failed') setBlock({ ...block, failed: true });
        if (measured !== 'done') return;
        reading.current = true;
        setLoading(true);
        setBlock({ ...block, pages: block.pages + 1 });
        readPage()
            .catch(() => setBlock(current => current.key === listKey ? { ...current, failed: true } : current))
            .finally(() => { reading.current = false; setLoading(false); });
    });
    // A list reports its end once for each height, and a block can fill by completing a row that was already there.
    useEffect(() => {
        if (enabled && isOnScreen(block.want - 1)) onEndReached();
    });

    return { limit: block.want, searching: short || loading, failed: block.failed, hasMore, more, onEndReached };
}

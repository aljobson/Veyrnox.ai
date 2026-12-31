import { useEffect, useState } from 'react';
import type { AssetLinks } from '../JobThumb';

const ignore = () => {};

/** Where a clip's file can be read: the copy on this phone, else a short-lived link to the person's own creation. */
export function useClipFile(mediaId: string | undefined, uri: string | undefined, links: AssetLinks | undefined): string | undefined {
    const [link, setLink] = useState<{ jobId: string; url: string }>();
    const jobId = !uri && mediaId?.startsWith('j-') ? mediaId.slice(2) : undefined;
    useEffect(() => {
        if (!jobId || !links) return;
        let live = true;
        void links.request(jobId).then(result => { if (live && result.kind === 'file') setLink({ jobId, url: result.url }); }, ignore);
        return () => { live = false; };
    }, [jobId, links]);
    // Replace puts new media on the same clip, and the old media's link must never be read as the new one's.
    return uri ?? (link && link.jobId === jobId ? link.url : undefined);
}

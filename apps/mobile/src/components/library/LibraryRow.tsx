import type { Href } from 'expo-router';
import { memo } from 'react';
import { creativeReuseHref } from '../../lib/creativeReuse';
import { t } from '../../lib/i18n';
import type { AssetLink } from '../../lib/libraryMedia';
import { jobKind } from '../../lib/jobKind';
import { canReuse, canSchedule } from '../../lib/libraryView';
import type { CatalogModel, Job, Kind } from '../../lib/media';
import { jobHref, songHref } from '../../lib/music/video/library';
import { askAboutHref, publishHref } from '../../lib/nextSteps';
import type { LibraryAudio } from '../../lib/useLibraryAudio';
import { createValueStore, useStored } from '../../lib/valueStore';
import type { VideoThumbnail } from 'expo-video';
import { LibraryItem } from '../LibraryItem';
import { MusicVideoFacts } from '../music/video/MusicVideoFacts';
import { SwipeToDelete } from '../SwipeToDelete';

/** A creation's address, or that it is held, and its poster once one is made. */
export interface LibraryFile { readonly link: AssetLink; readonly poster?: VideoThumbnail | null }

/** What a row can ask of the screen. One object for the life of the screen, so it never causes a redraw. */
export interface LibraryRowActions {
    open(href: Href): void;
    star(jobId: string): void;
    remove(jobId: string): void;
    toggleAudio(jobId: string): void;
}

interface Props {
    readonly job: Job;
    readonly kinds: ReadonlyMap<string, Kind>;
    readonly modelName?: string;
    readonly offers: readonly CatalogModel[];
    readonly file?: LibraryFile;
    readonly coverUri?: string;
    readonly now: number;
    readonly retentionKnown: boolean;
    readonly grid: boolean;
    readonly columns: number;
    readonly starred: boolean;
    /** On screen, with the Library in front. */
    readonly visible: boolean;
    /** One of the few videos that may play now. */
    readonly moving: boolean;
    readonly audioPlaying: boolean;
    readonly audioLoaded: boolean;
    readonly progress: LibraryAudio['progress'];
    onSeek(seconds: number): void;
    readonly deleting: boolean;
    readonly deletingThis: boolean;
    readonly actions: LibraryRowActions;
}

/** Read by every row with no seek bar: it never changes. */
const SILENT: LibraryAudio['progress'] = createValueStore({ position: 0, duration: 0 });

// One Library row. Memoised: a picture arriving for one creation, or a second of a song passing, redraws that row only.
export const LibraryRow = memo(function LibraryRow({ job, kinds, modelName, offers, file, coverUri, now, retentionKnown, grid, columns, starred, visible, moving, audioPlaying, audioLoaded, progress, onSeek, deleting, deletingThis, actions }: Props) {
    const id = job.job_id;
    const video = job.music_video;
    // Songs owns a saved song, so it is trashed there: a Delete here would only be refused (used_by_music).
    const song = job.music_song;
    const kind = jobKind(job, kinds);
    // Only the list shows a seek bar, so only there does the row follow the passing seconds.
    const seekable = audioLoaded && !grid && kind === 'audio';
    const heard = useStored(seekable ? progress : SILENT);
    const name = video ? video.song_title || t('app.music.video.title') : job.label || modelName || job.model_name || job.model_id;
    // As on the creation's own screen (ADR-0119): only a finished creation that has a file.
    // A music video's card stands for several jobs, so it is deleted on its own screen.
    const onDelete = !video && !song && job.state === 'succeeded' && job.has_asset ? () => actions.remove(id) : undefined;
    const row = <LibraryItem models={offers}
        onDelete={onDelete}
        onOpenSong={song ? () => actions.open(songHref(song.id)) : undefined}
        job={job}
        musicVideo={!!video}
        facts={video && visible ? <MusicVideoFacts id={video.id} done={video.part === 'join' && job.state === 'succeeded'} /> : undefined}
        retentionKnown={retentionKnown}
        now={now}
        media={{ ...(video?.part === 'shot' ? {} : file), coverUri, title: name, moving, audio: { playing: audioPlaying, toggle: () => actions.toggleAudio(id) } }}
        audioSeek={seekable ? { ...heard, onSeek } : undefined}
        name={name}
        kind={kind}
        grid={grid}
        columns={columns}
        starred={starred}
        canSchedule={!video && canSchedule(job, kinds)}
        canAsk={kind === 'image' && job.state === 'succeeded' && job.has_asset}
        onAsk={() => actions.open(askAboutHref(id))}
        canReuse={!video && canReuse(job, kinds)}
        onOpen={() => actions.open(jobHref(job))}
        onStar={() => actions.star(id)}
        onSchedule={() => actions.open(publishHref(id))}
        onReuse={() => { if (kind) actions.open(creativeReuseHref(id, kind)); }}
    />;
    // A two-column tile has no room to swipe; there it is long-press only.
    if (grid || !onDelete) return row;
    return <SwipeToDelete label={t('job.delete')} name={name} disabled={deleting} busy={deletingThis} locked={kind === 'audio' && audioLoaded} onDelete={onDelete}>{row}</SwipeToDelete>;
});

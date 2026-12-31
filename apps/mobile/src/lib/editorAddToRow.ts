import type { TrackKind } from './nativeEditorModel';

/** What the + on a row offers, in order. A video can be added from any row: it goes on a video row. */
const CHOICES: Record<TrackKind, readonly string[]> = {
    video: ['photos', 'files', 'library-video', 'library-image', 'asset-packs'],
    audio: ['add-sound', 'music', 'voiceover', 'library-audio', 'files', 'photos', 'library-video', 'asset-packs'],
    text: ['add-text', 'photos', 'files', 'library-video', 'library-image'],
};

export function addToRow<Row extends { id: string }>(kind: TrackKind, rows: readonly Row[]): Row[] {
    return CHOICES[kind].flatMap(id => rows.find(row => row.id === id) ?? []);
}

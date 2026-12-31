import { addToRow } from '../src/lib/editorAddToRow';

const row = (id: string) => ({ id, icon: 'plus', label: id, onPress: jest.fn() });
const rows = ['library-video', 'library-image', 'library-audio', 'photos', 'files', 'asset-packs', 'add-sound', 'music', 'voiceover', 'add-text', 'new-audio-track', 'clean-voice'].map(row);
const ids = (kind: 'video' | 'audio' | 'text') => addToRow(kind, rows).map(item => item.id);

test('the + on a video row offers this phone and cloud files before the Library', () => {
    expect(ids('video')).toEqual(['photos', 'files', 'library-video', 'library-image', 'asset-packs']);
});
test('the + on a sound row offers sound first, and a video too', () => {
    expect(ids('audio')).toEqual(['add-sound', 'music', 'voiceover', 'library-audio', 'files', 'photos', 'library-video', 'asset-packs']);
});
test('the + on a text row offers text first, and a video too', () => {
    expect(ids('text')).toEqual(['add-text', 'photos', 'files', 'library-video', 'library-image']);
});
test('a choice that this phone does not have is left out', () => {
    expect(addToRow('audio', rows.filter(item => item.id !== 'voiceover')).map(item => item.id)).not.toContain('voiceover');
});

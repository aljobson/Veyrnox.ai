import { Icon } from '../Icon';

// Music's names for the shared Phosphor icons: one distinct glyph per meaning.
const MUSIC_ICONS = {
  describe: 'article', lyrics: 'textLines', voice: 'microphone', genre: 'equalizer', mood: 'smiley', tempo: 'metronome',
  structure: 'treeStructure', song: 'musicNote', video: 'video', discover: 'compass', instruments: 'pianoKeys',
  library: 'books', albums: 'vinylRecord', playlists: 'playlist', beats: 'gridFour', labs: 'flask', studio: 'sliders',
  back: 'chevronLeft', spark: 'sparkle', chevron: 'chevronDown', aspect: 'frameCorners', quality: 'hd',
  captions: 'captions', privacy: 'lock', timer: 'timer', character: 'user', shots: 'filmSlate',
};

export function MusicCreateIcon({ name, className = 'h-5 w-5' }) {
  return <Icon name={MUSIC_ICONS[name] || name} size={20} className={className} />;
}

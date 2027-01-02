// Every film on the first questions, by file name.
import { createImage, createVideo } from './create.mjs';
import { editMusic } from './edit-music.mjs';
import { editVideo } from './edit-video.mjs';
import { publish } from './publish.mjs';
import { createSong } from './song.mjs';

export const FILMS = {
    'publish-a-video': publish,
    'create-a-video': createVideo,
    'create-an-image': createImage,
    'create-a-song': createSong,
    'edit-a-video': editVideo,
    'edit-music': editMusic,
};

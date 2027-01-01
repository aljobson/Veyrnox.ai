import { Image } from 'expo-image';
import type { ClipShape } from './editorUnseen';

/** Large enough to keep the shape to a part in three hundred. */
const READ_SIZE = 320;
/** Where the summary of a picture (a thumbhash) says that some of it can be seen through: the top bit of its third byte. */
const SEE_THROUGH = { byte: 2, bit: 0x80 };

/** The shape of an image, or null when it has parts that can be seen through or this cannot be told. */
export async function solidShape(uri: string): Promise<ClipShape | null> {
    const picture = await Image.loadAsync({ uri }, { maxWidth: READ_SIZE, maxHeight: READ_SIZE });
    const shape = { width: picture.width, height: picture.height };
    if (picture.mediaType === 'image/jpeg') return shape;
    const summary = atob(await Image.generateThumbhashAsync(picture));
    return summary.length > SEE_THROUGH.byte && !(summary.charCodeAt(SEE_THROUGH.byte) & SEE_THROUGH.bit) ? shape : null;
}

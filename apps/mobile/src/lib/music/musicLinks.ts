import { Platform } from 'react-native';
import { publicHandle, publicSlug } from './validatePublic';
export function publicTrackUrl(slug: string): string {
    if (!publicSlug(slug)) throw new Error('invalid_music_slug');
    return `https://veyrnox.ai/music/tracks/${slug}`;
}
export function publicCreatorUrl(handle: string): string {
    if (!publicHandle(handle)) throw new Error('invalid_music_handle');
    return `https://veyrnox.ai/music/creators/${handle}`;
}
// One link, one share item. iOS counts `message` and `url` as two items ("2 Links"); Android only reads `message`.
export function linkShareContent(url: string, os: string = Platform.OS): { url: string } | { message: string } {
    return os === 'ios' ? { url } : { message: url };
}

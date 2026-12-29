import { config, DEV_MOCK } from './config';

// Only the three exact fixtures served by the configured local development API.
// Do not admit arbitrary HTTP media, even on a development device.
export function isDemoMedia(url: string, kind: 'video' | 'image' | 'audio'): boolean {
    if (!DEV_MOCK || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(config.apiBase)) return false;
    const file = { video: 'clip.mp4', audio: 'audio.wav', image: 'asset.png' }[kind];
    return url === config.apiBase.replace(/\/$/, '') + '/' + file;
}

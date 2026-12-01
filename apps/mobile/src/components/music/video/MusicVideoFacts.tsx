import { Text } from '../../ui';
import { describeVideo } from '../../../lib/music/video/shared';
import { useMusicVideo } from '../../../lib/music/video/useMusicVideo';
import { useVideoAccount } from '../../../lib/music/video/useVideoAccount';
import { libraryFacts } from './VideoStatus';

/** How far a music video is and what it cost, on its Library card. A finished one needs no read: its screen has the receipt. */
export function MusicVideoFacts({ id, done }: { id: string; done: boolean }) {
    const who = useVideoAccount();
    const { video } = useMusicVideo(who, done ? null : id);
    return video ? <Text variant="footnote" tone="secondary">{libraryFacts(video, describeVideo(video))}</Text> : null;
}

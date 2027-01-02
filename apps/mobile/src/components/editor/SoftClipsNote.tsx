import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { hasSoftClips, type PictureSize } from '../../lib/editorSoftClips';
import { t } from '../../lib/i18n';
import type { Media, Timeline } from '../../lib/nativeEditorModel';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { studioColors as colors } from '../../theme';

type Props = { timeline: Timeline; measure: (media: Media) => Promise<PictureSize | null>; width: number; height: number; sizeName: string };

/** Says, before an export, that clips smaller than the chosen size will look soft. */
export function SoftClipsNote({ timeline, measure, width, height, sizeName }: Props) {
    const [softAt, setSoftAt] = useState<string | null>(null);
    const size = `${width}x${height}`;
    useEffect(() => {
        let stopped = false;
        void hasSoftClips(timeline, { width, height }, measure, () => stopped).then(soft => { if (!stopped) setSoftAt(soft ? size : null); });
        return () => { stopped = true; };
    }, [timeline, measure, width, height, size]);
    const note = softAt === size ? t('editorParity.softClips', { size: sizeName }) : null;
    useAnnouncement(note, { everywhere: true });
    return note ? <Text style={styles.note}>{note}</Text> : null;
}

const styles = StyleSheet.create({ note: { color: colors.muted, fontSize: 14, lineHeight: 20 } });

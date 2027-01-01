import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import type { ApiClient } from '../../lib/api';
import { measureClip } from '../../lib/editorClipSize';
import { hasSoftClips, type PictureSize } from '../../lib/editorSoftClips';
import { t } from '../../lib/i18n';
import type { Timeline } from '../../lib/nativeEditorModel';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { studioColors as colors } from '../../theme';

type Props = { api: Pick<ApiClient, 'request'>; timeline: Timeline; localMediaUris: Readonly<Record<string, string>>; width: number; height: number; sizeName: string };

/** Says, before an export, that clips smaller than the chosen size will look soft. */
export function SoftClipsNote({ api, timeline, localMediaUris, width, height, sizeName }: Props) {
    const [softAt, setSoftAt] = useState<string | null>(null), measured = useRef(new Map<string, PictureSize>());
    const size = `${width}x${height}`;
    useEffect(() => {
        let stopped = false;
        void hasSoftClips(timeline, { width, height }, async media => {
            const known = measured.current.get(media.id) ?? await measureClip(api as ApiClient, media, localMediaUris[media.id]);
            if (known) measured.current.set(media.id, known);
            return known;
        }, () => stopped).then(soft => { if (!stopped) setSoftAt(soft ? size : null); });
        return () => { stopped = true; };
    }, [api, timeline, localMediaUris, width, height, size]);
    const note = softAt === size ? t('editorParity.softClips', { size: sizeName }) : null;
    useAnnouncement(note, { everywhere: true });
    return note ? <Text style={styles.note}>{note}</Text> : null;
}

const styles = StyleSheet.create({ note: { color: colors.muted, fontSize: 14, lineHeight: 20 } });

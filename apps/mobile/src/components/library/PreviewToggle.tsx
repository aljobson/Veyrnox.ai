import { Chip } from '../ui';
import { setPreviewsPaused, usePreviewsPaused } from '../../lib/previewMotion';
import { t } from '../../lib/i18n';

export function PreviewToggle() {
    const paused = usePreviewsPaused();
    return <Chip label={t(paused ? 'cinemaBrowse.play' : 'cinemaUpload.pause')} selected={false} onPress={() => setPreviewsPaused(!paused)} />;
}

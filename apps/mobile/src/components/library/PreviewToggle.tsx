import { Button, Chip } from '../ui';
import { setPreviewsPaused, usePreviewsPaused } from '../../lib/previewMotion';
import { t } from '../../lib/i18n';

export function PreviewToggle({ iconOnly = false }: { iconOnly?: boolean }) {
    const paused = usePreviewsPaused();
    const label = t(paused ? 'cinemaBrowse.play' : 'cinemaUpload.pause');
    const toggle = () => setPreviewsPaused(!paused);
    if (iconOnly) return <Button variant="tertiary" size="sm" iconOnly icon={paused ? 'play' : 'pauseCircle'} style={{ paddingHorizontal: 0 }} label={label} onPress={toggle} />;
    return <Chip label={label} selected={false} onPress={toggle} />;
}

import { StatusNotice, type StatusNoticeTone } from '../ui';
import { t } from '../../lib/i18n';
import { useAnnouncement } from '../../lib/useAnnouncement';
export function MusicNotice({ message, retry, announce = true, tone }: { message: string; retry?: () => void; announce?: boolean; tone?: StatusNoticeTone }) {
    useAnnouncement(announce ? message : null, { onMount: true, everywhere: true });
    return <StatusNotice
        message={message}
        tone={tone ?? (retry ? 'error' : 'info')}
        announce={false}
        actionLabel={retry ? t('music.retry') : undefined}
        onAction={retry}
    />;
}

import { t } from '../../src/lib/i18n';

const NAMES = [...['video', 'audio', 'image', 'animate', 'sound', 'transform', 'result'].map(id => t(`app.create.action.${id}`)),
    ...['2', '3', '4'].map(count => t('app.create.action.images', { count }))];
/** The main button of a Create form as VoiceOver says it: what it makes, then the price. */
export const isCreateButton = (label: unknown) => typeof label === 'string' && NAMES.some(name => label.startsWith(`${name}. `));
/** The words drawn on the button. */
export const createButtonText = (action: string, credits: number | null) =>
    `${t(`app.create.action.${action}`)} · ${credits === null ? t('library.costFree') : t('app.create.cost', { count: String(credits) })}`;

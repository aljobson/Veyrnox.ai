import { tOr } from '../../../../lib/i18n/translate.mjs';
export function sunoError(t, code) {
  return tOr(t, `app.music.suno.err.${code}`, String(code || '').includes(' ') ? code : t('app.music.suno.err.unknown'));
}


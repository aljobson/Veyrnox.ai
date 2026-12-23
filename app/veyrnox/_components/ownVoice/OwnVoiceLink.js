'use client';
import { useI18n } from '../../../../components/I18nProvider';

export function OwnVoiceLink() {
  const { t } = useI18n();
  // A full page load: the microphone permission comes with the document, not with a client-side navigation.
  // eslint-disable-next-line @next/next/no-html-link-for-pages
  return <p className="mx-auto max-w-[1320px] px-4 pb-10 sm:px-8"><a href="/app/my-voice" className="inline-flex min-h-11 items-center font-bold text-vx-accent underline underline-offset-4">{t('app.myVoice.link')}</a></p>;
}

import Link from 'next/link';

export function TemplateTabs({ t, trends = false }) {
  return (
    <nav aria-label={t('label.Templates')} className="flex justify-center gap-6 py-4 text-sm font-semibold">
      <Link href="/app/templates" aria-current={!trends ? 'page' : undefined} className="py-2 aria-[current=page]:border-b-2 aria-[current=page]:border-vx-accent">{t('label.Templates')}</Link>
      <Link href="/app/trends" aria-current={trends ? 'page' : undefined} className="py-2 aria-[current=page]:border-b-2 aria-[current=page]:border-vx-accent">{t('trends.title')}</Link>
    </nav>
  );
}

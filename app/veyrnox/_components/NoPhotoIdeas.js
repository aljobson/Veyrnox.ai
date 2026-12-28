'use client';
import { useRouter } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider';
import { pluralKey } from '../../../lib/i18n/translate.mjs';
import { ideaDraft, ideaHref, NO_PHOTO_IDEAS } from '../_lib/noPhotoIdeas';
import { writeStudioDraft } from '../_lib/landingDraft';
import { useCatalog } from '../_lib/useCatalog';
import { TemplatePreview } from './TemplatePreview';

/** Our own text-only clips, each opening the studio with its words filled in. */
export function NoPhotoIdeas() {
  const { t, locale } = useI18n();
  const { models, live } = useCatalog();
  const router = useRouter();
  const cards = NO_PHOTO_IDEAS
    .map((idea) => ({ idea, model: models.find((model) => model.id === idea.model) }))
    .filter(({ model }) => model && !model.gated);
  if (!cards.length) return null;

  // A button, not a link: the words are handed over in this tab, so a new tab would open without them.
  function open(idea) {
    // With storage off the words are lost, but the studio still opens on the right model.
    try { writeStudioDraft(window.sessionStorage, ideaDraft(idea)); } catch { /* opens empty */ }
    router.push(ideaHref(idea));
  }

  return (
    <section aria-labelledby="no-photo-ideas" className="mt-12">
      <h2 id="no-photo-ideas" className="vx-display text-[30px] sm:text-[38px]">{t('app.noPhoto.title')}</h2>
      <p className="mt-2 max-w-2xl text-pretty text-base leading-7 text-vx-fg-muted">{t('app.noPhoto.lead')}</p>
      <ul className="-mx-4 mt-6 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:scroll-px-0 sm:px-0">
        {cards.map(({ idea, model }) => {
          const name = t(`app.noPhoto.idea.${idea.id}`);
          return (
            <li key={idea.id} data-testid="no-photo-idea" className="flex w-[280px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-vx-border bg-vx-panel sm:w-[320px]">
              <div className="relative aspect-video overflow-hidden bg-vx-base">
                <TemplatePreview src={idea.video} poster={idea.poster} name={name} />
              </div>
              <div className="flex flex-1 flex-col p-4">
                <h3 className="text-base font-bold leading-tight">{name}</h3>
                <p className="mt-1 text-xs text-vx-fg-muted">{model.name}</p>
                <p lang="en" dir="ltr" className="mb-4 mt-3 line-clamp-3 text-sm leading-6 text-vx-fg-body">{idea.prompt}</p>
                <div className="mt-auto flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => open(idea)}
                    aria-label={`${t('presets.use.template')}: ${name}`}
                    className="vx-press inline-flex min-h-11 items-center rounded-full bg-vx-accent px-4 text-sm font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover"
                  >
                    {t('presets.use.template')}
                  </button>
                  {live && <span className="text-sm font-bold text-vx-money">{t(pluralKey(t, locale, 'model.credits', model.credits), { n: model.credits })}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

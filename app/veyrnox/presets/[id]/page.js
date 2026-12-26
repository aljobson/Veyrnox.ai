import { TemplateSwapBoundary, TemplateSwapSummary, TemplateSwapLegacy } from '../../_components/TemplateSwapBoundary.js';
import { publicModelId } from '../../../../lib/publicModelIds.js';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { templateSourceAspect } from '../../../../lib/templateFraming.js';
import { getT } from '../../../../lib/i18n/server';
import { pageAlternates, openGraphLocale } from '../../../../lib/i18n/metadata.mjs';
import { rich } from '../../../../lib/i18n/rich';
import { localizedHref } from '../../../../lib/i18n/locales.mjs';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { connection } from 'next/server';
import { MarketingNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { TemplateRecipe } from '../../_components/TemplateRecipe';
import { FilmPlayer } from '../../_components/FilmPlayer';
import { ClipBadge } from '../../_components/ClipBadge';
import { SHOWCASE_CLIPS } from '../../_lib/showcase';
import { MODELS, presetTitle, templateModelId } from '../../_lib/tokens';
import { templateOfferedDurations } from '../../_lib/templateOfferedDurations.js';
import { templateModelName } from '../../_lib/templateCardOffer.js';
import { publicTemplateId } from '../../_lib/templateIds.js';
import { ALL_TEMPLATES, templateById } from '../../_lib/templates';
import { duplicateKeeperId } from '../../_lib/duplicateTemplateIds.js';
import { IMAGE_TEMPLATES } from '../../_lib/imageTemplates.js';
import { templateRecipe } from '../../_lib/templateRecipe.js';
import { privateTemplateRecipe } from '../../_lib/privateTemplateRecipe.js';
import { templatePromptsPrivate } from '../../../../lib/templatePromptPrivacy.js';
import { isVideoTemplate } from '../../_lib/templatePromptVisibility.js';
import { TemplateImage } from '../../_components/TemplateImage';
import { templateRecreateEnabled } from '../../_lib/templateRecreate.js';
import { OPEN_GRAPH_BASE } from '../../../seo';

// Preserve the video build-parameter list. Image IDs are always request-only.
// Actual HTML still inherits the nonce-CSP root policy (ADR-0060).
export function generateStaticParams() {
  return ALL_TEMPLATES.map((p) => ({ id: p.id }));
}
export const dynamicParams = true;

async function imageRequestBoundary(id) {
  // Check even unpublished image IDs after a request boundary, never at build time.
  if (IMAGE_TEMPLATES.some(template => template.id === id)) await connection();
}

export async function generateMetadata({ params }) {
  const { locale, t } = await getT();
  const { id } = await params;
  await imageRequestBoundary(id);
  const template = duplicateKeeperId(publicTemplateId(id)) ? null : templateById(id);
  if (!template) return { title: t("presets.detail.templateNotFound"), robots: { index: false } };
  const title = presetTitle(template.name);
  const description = t('presets.detail.metaDescription', { title, model: template.model });
  return {
    title: t('presets.detail.metaTitle', { title }),
    description,
    alternates: pageAlternates(locale, `/presets/${template.id}`),
    openGraph: { ...OPEN_GRAPH_BASE, title: t('meta.siteTitle', { title }), description, url: localizedHref(locale, `/presets/${template.id}`), ...openGraphLocale(locale) },
  };
}

export default async function TemplatePage({ params }) {
  const { locale, t } = await getT();
  const { id } = await params;
  await imageRequestBoundary(id);
  const keeperId = duplicateKeeperId(publicTemplateId(id));
  if (keeperId) permanentRedirect(localizedHref(locale, `/presets/${encodeURIComponent(keeperId)}`));
  const template = templateById(id);
  if (!template) notFound();
  if (template.id !== id) permanentRedirect(localizedHref(locale, `/presets/${encodeURIComponent(template.id)}`));
  const modelId = templateModelId(template);
  // The same name the template's card shows (lib: templateCardOffer.js).
  const modelName = templateModelName(template);
  // ADR-0351 amendment 23: with the key on, a video template's page data (props handed to the client components) carries a
  // placeholder instead of its prompt, and the contract's own texts the same way. Title, model, inputs and steps are unchanged.
  const promptsPrivate = templatePromptsPrivate(process.env) && isVideoTemplate(template);
  const recipe = promptsPrivate ? privateTemplateRecipe(template) : templateRecipe(template);
  const clip = SHOWCASE_CLIPS[template.clipKey];
  const sourceAspect = templateSourceAspect(template, clip?.aspectRatio ?? template.previewAspect);
  // The staging-only Recreate card is built from the prompt text, so a private template does not offer it.
  const TemplateRecreate = templateRecreateEnabled() && !promptsPrivate
    ? (await import('../../_components/TemplateRecreate')).TemplateRecreate
    : null;
  return (
    <div className="min-h-dvh">
      <MarketingNav />
      {/* The shell every public page shares, so this page starts on the
          logo's edge. Its own width is the inner block. */}
      <Main className="max-w-[1300px] mx-auto px-4 sm:px-6 pt-4 sm:pt-7 pb-20">
        <div className="mx-auto max-w-[1052px]">
        <Link href={localizedHref(locale, '/presets')} className="text-[14px] text-vx-fg-muted hover:text-vx-fg underline-offset-4 hover:underline">{t("home.templates.all")}</Link>
        {/* In one column the name, model and inputs come before the preview:
            a 9:16 clip fills a phone's first screen and used to push the
            title below it. From lg the preview is the left column again and
            spans both rows; the first row hugs the heading (auto) so a tall
            clip cannot open a gap above the recipe. */}
        <TemplateSwapBoundary key={template.id} id={template.id}><div className="mt-3 grid gap-x-7 gap-y-4 md:grid-cols-[minmax(0,1fr)_minmax(360px,1fr)] md:grid-rows-[auto_1fr]">
          <div className="min-w-0 md:col-start-2 md:row-start-1">
            <p className="text-sm font-semibold text-vx-fg-muted">
              {tOr(t, `presets.cat.${template.category}`, template.category)}{template.isNew ? t("presets.detail.new") : ''}
            </p>
            <h1 className="vx-display mt-1 text-balance text-2xl wrap-anywhere sm:text-4xl">{presetTitle(template.name)}</h1>
            <TemplateSwapSummary><p className="mt-4 text-vx-fg-body">
              {rich(t('presets.detail.runsOn'), { model: modelId ? <Link href={localizedHref(locale, `/models/${encodeURIComponent(publicModelId(modelId))}`)} className="font-bold underline underline-offset-4">{modelName}</Link> : <span className="font-bold">{template.model}</span> })}
            </p>
            {template.needs && (sourceAspect ? (
              <div className="mt-4 rounded-xl border border-vx-border px-4 py-3 text-[14px] text-vx-fg-body">
                <p>{t('presets.detail.inputs', { inputs: tOr(t, `presets.needs.${template.needsKey || template.id}`, template.needs) })}</p>
                <p className="mt-2 font-bold">{t('presets.detail.sourceAspect', { aspect: sourceAspect })}</p>
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-vx-border px-4 py-3 text-[14px] text-vx-fg-body">
                {t('presets.detail.inputs', { inputs: tOr(t, `presets.needs.${template.needsKey || template.id}`, template.needs) })}
              </p>
            ))}</TemplateSwapSummary>
          </div>
          <div className="min-w-0 md:col-start-1 md:row-start-1 md:row-span-2">
            {template.kind === 'image' ? <TemplateImage preset={template} photoNotice={false} className="mx-auto max-h-[35svh] w-full rounded-2xl md:max-h-[72svh]" /> : clip ? (
              <div className="relative mx-auto max-w-[480px] [&_video]:object-contain [&_div:has(>video)]:max-h-[32svh] md:[&_div:has(>video)]:max-h-[70svh]">
                <FilmPlayer key={template.id} film={clip} label={t('presets.detail.preview', { title: presetTitle(template.name) })} aspectRatio={clip.aspectRatio || template.previewAspect || '9 / 16'} />
                <ClipBadge clip={clip} />
                <p className="mt-3 text-sm text-vx-fg-muted">{clip.generatedOnVeyrnox ? t("presets.detail.highQualityFiveSecondPreviewGenerated") : t("presets.detail.highQualityFiveSecondInspirationPreview")}</p>
              </div>
            ) : <div className="min-h-[280px] rounded-2xl lg:min-h-[480px]" style={{ background: template.bg }} aria-hidden />}
          </div>
          <div className="min-w-0 md:col-start-2 md:row-start-2">
            <TemplateRecipe key={template.id} preset={recipe} offeredDurations={templateOfferedDurations(MODELS.find(model => model.id === modelId))} generatedPreview={clip?.generatedOnVeyrnox} />
            {clip && TemplateRecreate && <TemplateSwapLegacy><TemplateRecreate preset={{ id: template.id, name: template.name, prompt: template.prompt }} /></TemplateSwapLegacy>}
          </div>
        </div></TemplateSwapBoundary>
        </div>
      </Main>
    </div>
  );
}

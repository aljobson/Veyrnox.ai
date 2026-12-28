import { MarketingNav } from '../_components/NavBar';
import { Main } from '../_components/Main';
import { FooterForest } from '../_sections/footer';
import { getT } from '../../../lib/i18n/server';
import { caseTab, UseCaseDirectory } from '../_components/UseCaseDirectory';

export async function generateMetadata({searchParams}) {
  const [id,title]=caseTab((await searchParams).section);
  return {title, alternates:{canonical:'/'+id}};
}

export default async function UseCasesPage({searchParams}) {
  const {locale,t}=await getT();
  const {section}=await searchParams;
  return <div className="min-h-dvh">
    <MarketingNav/>
    <Main className="mx-auto max-w-[1680px] px-3 pb-12 pt-6 sm:px-6">
      <UseCaseDirectory section={section}/>
    </Main>
    <FooterForest locale={locale} t={t} flush/>
  </div>;
}

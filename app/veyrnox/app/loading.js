import { getT } from '../../../lib/i18n/server';
import { AppNav } from '../_components/NavBar';
import { Main } from '../_components/Main';
import { Bone, Bones, Skeleton } from '../_components/Skeleton';

// Fallback for the signed-in app: its nav, a title and cards. Without it these
// routes showed the landing page's shape (announcement bar, hero, five tiles).
export default async function Loading() {
  const { t } = await getT();
  return (
    <div className="min-h-dvh">
      <AppNav readAccount={false} />
      <Main className="max-w-[1300px] mx-auto px-4 sm:px-8 pt-10 pb-16">
        <Skeleton label={t('chrome.loading')}>
          <Bone className="h-10 w-64 rounded-xl sm:h-13 sm:w-96" />
          <Bone className="mt-4 h-5 w-full max-w-[560px] rounded-full" />
          <Bones count={6} className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" itemClassName="h-64 rounded-2xl" />
        </Skeleton>
      </Main>
    </div>
  );
}

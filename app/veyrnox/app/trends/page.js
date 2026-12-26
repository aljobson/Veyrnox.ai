import { TemplateTabs } from '../../../../components/TemplateTabs';
import { getT } from '../../../../lib/i18n/server';
import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { Trends } from '../../_components/Trends';
import styles from '../../_components/StudioFrame.module.css';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('trends.title') };
}

export default async function StudioTrendsPage({ searchParams }) {
  const { t } = await getT();
  const params = await searchParams;
  return (
    <div className={styles.frame}>
      <AppNav active="templates" />
      <Main className={styles.main}>
        <TemplateTabs t={t} trends />
        <Trends initialTrend={params?.trend} />
      </Main>
    </div>
  );
}

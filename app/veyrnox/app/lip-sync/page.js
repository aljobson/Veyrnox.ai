import { getT } from '../../../../lib/i18n/server';
import { ClientOnlyPerformanceStudio } from '../performance/ClientOnlyPerformanceStudio';
import { Main } from '../../_components/Main';

export async function generateMetadata() { const { t } = await getT(); return { title: t('tools.t.lipsync.label') }; }

export default function LipSyncPage() {
  return <Main><ClientOnlyPerformanceStudio /></Main>;
}

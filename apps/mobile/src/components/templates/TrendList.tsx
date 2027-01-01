import { t } from '../../lib/i18n';
import { searchTrends, TREND_TAGS, trendOffer, trendPageHref } from '../../lib/trendTemplates';
import { ShotTemplateList } from './MotionTemplateList';

// Templates > Trends: the website's Trends, by category or by words.
export const TrendList = () => <ShotTemplateList groups={Object.entries(TREND_TAGS).map(([id, label]) => ({ id, name: t(label) }))}
    search={searchTrends} priceOf={trendOffer} hrefOf={trendPageHref} />;

import { STUDIO_GROUPS, searchStudioProjects } from '../../lib/studioProjects';
import { ShotTemplateList } from './MotionTemplateList';

// Templates > Collections: the website's Studio projects, in its collections.
export const StudioProjectList = () => <ShotTemplateList groups={STUDIO_GROUPS} search={searchStudioProjects} />;

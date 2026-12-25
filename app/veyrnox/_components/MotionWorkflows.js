'use client';

import { useI18n } from '../../../components/I18nProvider.jsx';
import { useCatalog } from '../_lib/useCatalog.js';
import { buildAllToolsSections } from '../_lib/toolIcons.mjs';
import { useEditorEnabled } from './EditorFlag.js';
import { usePublishEnabled } from './PublishFlag.js';
import { useSharedNav } from './FirstRunFlag.js';
import { AllToolsView } from './AllToolsView.jsx';
import { WorkflowsPanel } from './chat/WorkflowsPanel.js';

// Share the Tools directory's live model checks and the existing skill paths.
// Hidden workspaces must remain hidden even when a template links here.
export default function MotionWorkflows({ say }) {
  const { t } = useI18n();
  const { models, loading, live, reload } = useCatalog();
  const editor = useEditorEnabled();
  const publish = usePublishEnabled();
  const { enabled: sharedNav } = useSharedNav();
  const sections = buildAllToolsSections({
    t, sharedNav, flags: { editor, publish }, includeToolsLauncher: false,
    models: live ? models.map(model => ({ ...model, capabilities: { media: model.media } })) : [],
  });
  return (
    <div className="mt-5 space-y-6">
      <WorkflowsPanel />
      {loading ? <p role="status">{say('checking')}</p>
        : live ? <AllToolsView sections={sections} headingLevel={3} testId="motion-tools" />
        : <button className="min-h-11 text-vx-accent" type="button" onClick={reload}>{say('refreshTools')}</button>}
    </div>
  );
}

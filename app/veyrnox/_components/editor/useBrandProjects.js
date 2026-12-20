'use client';
import { useEffect, useState } from 'react';
import { gatewayFetch } from '../../_lib/gateway';
import { hideBrandProject, readHiddenBrandProjects } from '../../_lib/brandHiddenProjects';
import { getStoredUserId } from '../../../lib/authClient';

/** The workspace's projects for the Brand kit list, without the ones removed from it. `hide` never calls the server. */
export function useBrandProjects(workspaceId) {
  const [rows, setRows] = useState({ workspaceId: null, projects: [], hidden: [] });
  useEffect(() => {
    if (!workspaceId) return undefined;
    const controller = new AbortController(), account = getStoredUserId();
    gatewayFetch(`/projects?workspace_id=${encodeURIComponent(workspaceId)}`, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted || account !== getStoredUserId()) return;
      setRows({ workspaceId, projects: result.projects || [], hidden: readHiddenBrandProjects(account, workspaceId) });
    }).catch(() => { /* The chips only narrow the files below; Browse still lists every file and shows its own error. */ });
    return () => controller.abort();
  }, [workspaceId]);
  const current = rows.workspaceId === workspaceId ? rows : { projects: [], hidden: [] };
  return {
    hidden: current.hidden,
    visible: current.projects.filter(project => !current.hidden.includes(project.id)),
    hide: projectId => setRows({ ...current, workspaceId, hidden: hideBrandProject(getStoredUserId(), workspaceId, projectId, current.hidden) }),
  };
}

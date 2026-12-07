export function StudioWorkflowIcon({ workflow, size = 'card' }) {
  if (!workflow) return null;
  const detail = size === 'detail';
  return (
    <span
      aria-hidden="true"
      data-workflow-icon={workflow.id}
      className={`grid shrink-0 place-items-center border border-vx-border bg-vx-panel text-vx-fg ${detail ? 'size-16 rounded-2xl sm:size-[72px]' : 'size-12 rounded-2xl'}`}
    >
      <svg className={detail ? 'size-9' : 'size-7'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d={workflow.path} />
      </svg>
    </span>
  );
}

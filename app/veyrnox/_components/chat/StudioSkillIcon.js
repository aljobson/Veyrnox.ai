import { studioSkillIcon } from '../../_lib/studioSkillIcons';

const sizes = {
  chip: 'size-5 rounded-md',
  card: 'size-11 rounded-xl',
  detail: 'size-16 rounded-2xl sm:size-[72px]',
};

export function StudioSkillIcon({ skillId, size = 'card', className = '' }) {
  const icon = studioSkillIcon(skillId);
  if (!icon) return null;

  return (
    <span
      aria-hidden="true"
      data-skill-icon={skillId}
      className={`grid shrink-0 place-items-center border border-vx-border bg-vx-panel text-vx-fg ${sizes[size] || sizes.card} ${className}`}
    >
      <svg className={size === 'detail' ? 'size-9' : size === 'chip' ? 'size-3.5' : 'size-6'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d={icon.path} />
      </svg>
    </span>
  );
}

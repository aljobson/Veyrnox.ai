import { TOOL_ICON_DISPLAY_PX, TOOL_ICON_STROKE_WIDTH, TOOL_ICON_VIEWBOX, toolIconForKey } from '../_lib/toolIcons.mjs';

// 24x24 master open line drawing, 1.75-unit stroke, rounded caps and joins, transparent interior.
// Displayed at 28 CSS px on web (2.04 stroke), 20 CSS px in compact sidebar (1.46 stroke).
// Always decorative (aria-hidden); the enclosing link or button supplies the accessible name.
export function ToolIcon({ name, size = TOOL_ICON_DISPLAY_PX, className = '' }) {
  const paths = toolIconForKey(name);
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox={TOOL_ICON_VIEWBOX}
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={TOOL_ICON_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {paths.map((d, index) => (
        <path key={index} d={d} />
      ))}
    </svg>
  );
}

// 18-unit circular lock badge at the lower trailing edge (reversed in RTL via end-0),
// 12-unit padlock inside. Decorative: status text exposes the restriction to screen readers.
export function ToolLockBadge() {
  return (
    <span aria-hidden="true" className="vx-all-tools-lock">
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 12 12"
        width={12}
        height={12}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2.5" y="5.5" width="7" height="4.75" rx="1.25" />
        <path d="M4.25 5.5V4a1.75 1.75 0 0 1 3.5 0v1.5" />
      </svg>
    </span>
  );
}

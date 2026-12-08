'use client';
import { Icon } from '../Icon';

export function StatusLine({ message, tone = 'neutral', icon = 'question', action, ...props }) {
  if (!message) return null;
  return <div {...props} role={tone === 'danger' ? 'alert' : 'status'} className={`flex items-start gap-2 text-xs ${tone === 'danger' ? 'text-vx-danger' : 'text-vx-fg-muted'}`}>
    <Icon name={icon} size={20} />
    <span className="min-w-0">{message}{action && <span className="ms-2">{action}</span>}</span>
  </div>;
}

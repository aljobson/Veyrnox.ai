'use client';
import { Icon } from '../Icon';

/** `announce` is for a message that changes as the user types: the message is only shown, and this fixed text is what is spoken. */
export function StatusLine({ message, announce, tone = 'neutral', icon = 'question', action, ...props }) {
  if (!message) return null;
  return <div {...props} role={tone === 'danger' ? 'alert' : 'status'} {...(announce ? { role: undefined } : {})} className={`flex items-start gap-2 text-xs ${tone === 'danger' ? 'text-vx-danger' : 'text-vx-fg-muted'}`}>
    <Icon name={icon} size={20} />
    <span className="min-w-0">{message}{action && <span className="ms-2">{action}</span>}</span>
    {announce && <span role="alert" className="sr-only">{announce}</span>}
  </div>;
}

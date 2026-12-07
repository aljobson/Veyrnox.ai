import { Icon } from './Icon';

// Micro-label chip: JetBrains Mono, uppercase, tracking, 10-11px.
// Every tone carries an icon so meaning survives color-blindness (deutan/protan/tritan)
// and monochrome print. Set `noGlyph` to opt out only when the surrounding text
// already carries an equivalent signal.
export function Chip({ tone = 'neutral', children, className = '', noGlyph = false }) {
  const tones = {
    neutral: { cls: 'border-vx-border text-vx-fg-muted',                                 icon: null  },
    accent:  { cls: 'border-vx-accent/40 text-vx-accent bg-vx-accent/[0.07]',            icon: 'check'  },
    money:   { cls: 'border-vx-money/40 text-vx-money bg-vx-money/[0.07]',               icon: 'diamond'  },
    danger:  { cls: 'border-vx-danger/40 text-vx-danger bg-vx-danger/[0.07]',            icon: 'close'  },
    solid:   { cls: 'border-transparent bg-vx-money text-vx-money-ink',                  icon: 'starFill'  },
    warn:    { cls: 'border-vx-warn/40 text-vx-warn bg-vx-warn/[0.07]',                  icon: 'warning'  },
  };
  const t = tones[tone] || tones.neutral;
  return (
    <span className={`inline-flex items-center gap-1.5 font-vx-mono text-[10px] font-bold uppercase tracking-[0.12em] rounded-full border px-3 py-1.5 ${t.cls} ${className}`}>
      {!noGlyph && t.icon && <Icon name={t.icon} size={10} />}
      {children}
    </span>
  );
}

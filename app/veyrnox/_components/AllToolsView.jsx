'use client';

import Link from 'next/link';
import { ToolIcon, ToolLockBadge } from './ToolIcon';
import { useI18n } from '../../../components/I18nProvider';

// All tools grouped view (TOOLS-ICONS.md revision 2):
// Semantic section headings (20/26 semibold), 56x56 round tiles with 28x28 icons centered inside,
// centered 14/19 medium labels with full wrapping, optional lock badge and 13/18 status line.
// Never triggers a purchase from a tile; preserves existing destinations and Create checks.
export function AllToolsView({
  sections = [],
  onSelect,
  activeHref = '',
  headingLevel = 2,
  className = '',
  testId = 'all-tools-grouped',
}) {
  const { t, href: localHref } = useI18n();
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const normalizedActiveHref = activeHref ? localHref(activeHref) : '';
  if (!sections.length) return null;

  return (
    <div className={`vx-all-tools ${className}`} data-testid={testId}>
      {sections.map((section) => {
        const headingId = `vx-all-tools-sec-${section.id}`;
        return (
          <section key={section.id} aria-labelledby={headingId} className="vx-all-tools-section">
            <Heading id={headingId} className="vx-all-tools-heading">
              {section.title}
            </Heading>
            <ul className="vx-all-tools-grid">
              {section.items.map((item) => {
                const disabled = Boolean(item.disabled);
                const locked = Boolean(item.locked) && !disabled;
                const statusText = item.status || (locked ? t('tools.planRequired') : '');
                const statusId = statusText ? `vx-all-tools-status-${section.id}-${item.key}` : undefined;
                const resolvedHref = item.href ? localHref(item.href) : '';
                const current = Boolean(normalizedActiveHref) && resolvedHref === normalizedActiveHref;

                const tileBody = (
                  <>
                    <span className="vx-all-tools-circle-wrap">
                      <span className={`vx-all-tools-circle ${disabled ? 'vx-all-tools-circle-disabled' : ''}`}>
                        <ToolIcon name={item.icon || item.key} size={28} />
                      </span>
                      {locked && <ToolLockBadge />}
                    </span>
                    <span className={`vx-all-tools-label ${current ? 'vx-all-tools-label-current' : ''}`}>
                      {item.label}
                    </span>
                    {statusText && (
                      <span id={statusId} className={`vx-all-tools-status ${disabled ? 'vx-all-tools-status-disabled' : ''}`}>
                        {statusText}
                      </span>
                    )}
                  </>
                );

                if (disabled) {
                  return (
                    <li key={item.key} className="vx-all-tools-cell">
                      <div
                        role="group"
                        aria-disabled="true"
                        aria-label={item.label}
                        aria-describedby={statusId}
                        className="vx-all-tools-tile vx-all-tools-tile-disabled"
                      >
                        {tileBody}
                      </div>
                    </li>
                  );
                }

                const usePlainAnchor = resolvedHref.includes('#');
                const LinkTag = usePlainAnchor ? 'a' : Link;
                return (
                  <li key={item.key} className="vx-all-tools-cell">
                    <LinkTag
                      href={resolvedHref}
                      onClick={onSelect}
                      aria-label={item.label}
                      aria-current={current ? 'page' : undefined}
                      aria-describedby={statusId}
                      className="vx-all-tools-tile"
                    >
                      {tileBody}
                    </LinkTag>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

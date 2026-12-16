'use client';
import { useI18n } from '../../../components/I18nProvider';

// The paywall header (PAYWALL-6PILLAR-WEB-01). A dark-cinema backdrop drawn in CSS alone: no video file, no
// poster image and no icons, so it renders the same before any media ships and never shows a broken player.
// Each surface has its own words; Generation plans, credit packs and Publish plans never share a header.
const COPY = {
  generation: { eyebrow: 'app.paywall.generation.eyebrow', heading: 'app.paywall.generation.title', body: 'app.paywall.generation.body', note: 'app.paywall.generation.note' },
  packs: { eyebrow: 'app.paywall.packs.eyebrow', heading: 'app.paywall.packs.title', body: 'app.paywall.packs.body', note: null },
  publish: { eyebrow: 'app.paywall.publish.eyebrow', heading: null, body: 'app.paywall.publish.body', note: 'app.paywall.publish.note' },
};
export const HEADING = 'mt-2 text-[28px] font-black leading-tight sm:text-[36px]';
// Amber keyboard focus on the dark paywall cards: 11.8:1 on #1B1D20 and 10.8:1 on #29241B (needs 3:1, WCAG 1.4.11).
export const FOCUS_RING = ['focus-visible:outline', 'focus-visible:outline-2', 'focus-visible:outline-offset-2', 'focus-visible:outline-[#FFD184]'].join(' ');
const BACKDROP = {
  backgroundColor: '#101113',
  backgroundImage: 'radial-gradient(120% 80% at 85% 0%, rgba(255,209,132,0.16), transparent 60%), radial-gradient(90% 70% at 0% 100%, rgba(255,209,132,0.07), transparent 65%), repeating-linear-gradient(90deg, rgba(250,250,250,0.025) 0 1px, transparent 1px 6px)',
};

/**
 * A surface whose route already owns a named heading (Publish Plan) has no heading of its own here: its page passes
 * that heading in as the child, so it stays the one people, screen readers and Vey already know. Elsewhere the
 * children follow the body (the six-tool guide).
 * @param {{ surface: 'generation' | 'packs' | 'publish', id?: string, as?: 'h1' | 'h2', children?: any }} props
 */
export function OfferHeader({ surface, id, as: Heading = 'h2', children }) {
  const { t } = useI18n();
  const copy = COPY[surface];
  if (!copy) return null;
  return (
    <header data-offer-surface={surface} className="relative overflow-hidden rounded-[18px] border border-[#85898F]/30 p-4 text-[#FAFAFA] sm:p-6" style={BACKDROP}>
      <p className="font-vx-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFD184]">{t(copy.eyebrow)}</p>
      {copy.heading ? <Heading id={id} className={HEADING}>{t(copy.heading)}</Heading> : children}
      <p className="mt-3 max-w-[58ch] leading-[1.6] text-[#C9CBD1]">{t(copy.body)}</p>
      {copy.note && <p className="mt-2 text-sm font-bold text-[#FAFAFA]">{t(copy.note)}</p>}
      {copy.heading && children}
    </header>
  );
}

const GUIDE = [
  { group: 'app.paywall.guide.create', note: null, tools: [['video', 'videoBody'], ['song', 'songBody'], ['image', 'imageBody']] },
  { group: 'app.paywall.guide.tools', note: 'app.paywall.guide.toolsNote', tools: [['editing', 'editingBody'], ['music', 'musicBody']] },
  { group: 'app.paywall.guide.discover', note: null, tools: [['streaming', 'streamingBody']] },
];

/** The six tools, behind one disclosure: a short guide to what the credits are for, with no icons and no prices. */
export function SixToolGuide() {
  const { t } = useI18n();
  return (
    <details data-six-tool-guide className="mt-4 rounded-[18px] border border-[#85898F]/40 bg-[#1B1D20] p-4 text-[#FAFAFA]">
      <summary className={`cursor-pointer rounded font-bold text-[#FFD184] ${FOCUS_RING}`}>{t('app.paywall.guide.toggle')}</summary>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        {GUIDE.map(({ group, note, tools }) => (
          <section key={group} aria-label={t(group)}>
            <h3 className="text-sm font-bold">{t(group)}</h3>
            {note && <p className="mt-1 text-xs text-[#C9CBD1]">{t(note)}</p>}
            <ul className="mt-2 space-y-2">
              {tools.map(([name, body]) => (
                <li key={name}>
                  <p className="text-sm font-bold">{t(`app.paywall.guide.${name}`)}</p>
                  <p className="text-sm text-[#C9CBD1]">{t(`app.paywall.guide.${body}`)}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </details>
  );
}

import Link from 'next/link';
import { Icon } from '../_components/Icon';
import { HIGGSFIELD, PUBLISH_MONTHLY_CENTS, formatCents } from '../_lib/leavingHiggsfield';

// Editor limits and networks are pinned to the product by tests/leavingHiggsfield.test.mjs.
const services = [
  {
    id: 'edit',
    icon: 'scissors',
    title: 'Edit it',
    lead: 'Editing and exporting use no credits. Bring clips you made anywhere, including the ones you downloaded from Higgsfield.',
    points: [
      'Up to 16 tracks and 10 minutes, for video, music, voice and titles.',
      'Captions you can write, import and correct.',
      'A photo editor for your pictures.',
      'AI steps are optional. You see the credit price before you run one.',
    ],
    link: { href: '/editors', label: 'See the editors' },
  },
  {
    id: 'post',
    icon: 'send',
    title: 'Post it',
    lead: `Posting needs the Publish Plan, ${formatCents(PUBLISH_MONTHLY_CENTS)} a month, and uses no credits. You can connect your accounts before you subscribe.`,
    points: [
      'Video to YouTube, TikTok, Instagram, Facebook, X and LinkedIn. Pictures to all of them except YouTube.',
      'A calendar where you drag a post to a new day.',
      'Approval links, so a client can say yes without an account.',
      'TikTok posts arrive in your TikTok inbox, and you finish them in the app.',
    ],
    link: { href: '/publish', label: 'See Publish' },
  },
];

export function EditAndPost({ linkClass }) {
  return (
    <>
      <div className="mt-8 grid gap-x-16 gap-y-12 md:grid-cols-2">
        {services.map((service) => (
          <div key={service.id} className="border-t-2 border-vx-fg pt-6">
            <h3 className="flex items-center gap-3 text-2xl font-black"><Icon name={service.icon} size={26} className="text-vx-accent" />{service.title}</h3>
            <p className="mt-4 max-w-[52ch] text-lg text-vx-fg-body">{service.lead}</p>
            <ul className="mt-6 border-b border-vx-border">
              {service.points.map((point) => <li key={point} className="border-t border-vx-border py-3">{point}</li>)}
            </ul>
            <Link href={service.link.href} className={`${linkClass} mt-5 inline-flex min-h-11 items-center`}>{service.link.label}</Link>
          </div>
        ))}
      </div>
      <p className="mt-10 max-w-[78ch] text-vx-fg-body">
        <strong className="text-vx-fg">Higgsfield can edit and post too.</strong> Its <a href={HIGGSFIELD.sources.editing} className={linkClass}>Editing Room</a> uses AI to change a moment you pick in a clip. Its paid plans can <a href={HIGGSFIELD.sources.posting} className={linkClass}>post on a schedule</a> to TikTok, Instagram, LinkedIn, Threads and X. We do not post to Threads yet, so stay there if you need that.
      </p>
    </>
  );
}

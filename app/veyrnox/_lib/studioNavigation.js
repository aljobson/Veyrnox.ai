export function activeStudioDestination(pathname, items) {
  const path = (pathname || '').replace(/^\/veyrnox/, '') || '/';
  if (path === '/app') return 'explore';
  return items
    .filter((item) => item.href !== '/app' && (path === item.href || path.startsWith(`${item.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.key ?? null;
}

// One table for every signed-in destination. The sidebar, the compact menu and
// the active-route lookup all derive from it, so a destination is added, gated
// or renamed in one place. `labelKey` is a full i18n key, or `label.<English>`.
// `flag` names a feature switch; `menu: false` keeps a row out of the phone menu.
// `nav: false` keeps a row out of the sidebar AND the phone menu while its route
// stays live (deep links, the active-route lookup and search still work). The
// visible nav is the product pillars only: Create (image and video models
// behind its goal chips), Creative tools (guided outcomes), Audio (music, speech, dialogue and performance), Editor, Publish and Cinema, with
// Library, Credits and the Vey chat as the utility group.
import { FILM_STUDIO_ENABLED } from './filmStudioSwitch.js';

export const STUDIO_DESTINATIONS = [
  { section: 'tools', key: 'create', href: '/app/create', labelKey: 'label.Create', icon: 'image' },
  { section: 'tools', key: 'canvas', href: '/app/canvas', labelKey: 'app.film.canvas.pageTitle', hintKey: 'app.film.canvas.navHint', icon: 'slate' },
  { section: 'tools', key: 'tools', href: '/app/tools', labelKey: 'label.Tools', icon: 'tools' },
  { section: 'tools', key: 'features', href: '/app/features', labelKey: 'app.create.creativeTools', icon: 'wand' },
  { section: 'tools', key: 'audio', href: '/app/audio', labelKey: 'app.audio.title', icon: 'music' },
  // Two editors: Smart Cut opens the Library in its clip-picking mode
  // (the #smart-cut hash the Library already reads); Professional is the timeline.
  { section: 'tools', key: 'smartCut', href: '/app/library#smart-cut', labelKey: 'app.nav.smartCut', hintKey: 'app.nav.smartCutHint', icon: 'cutWave' },
  { section: 'tools', key: 'editor', href: '/app/editor', labelKey: 'app.nav.professional', hintKey: 'app.nav.professionalHint', icon: 'scissors', flag: 'editor' },
  { section: 'tools', key: 'publish', href: '/app/publish', labelKey: 'app.nav.publish', icon: 'send', flag: 'publish' },
  { section: 'tools', key: 'cinema', href: '/social-cinema', labelKey: 'label.Social Cinema', icon: 'film' },
  { section: 'assets', key: 'library', href: '/app/library', labelKey: 'label.Library', icon: 'library' },
  { section: 'assets', key: 'brandKit', href: '/app/brand-kit', labelKey: 'app.editor.rail.brand', icon: 'palette', flag: 'projects' },
  { section: 'assets', key: 'credits', href: '/app/credits', labelKey: 'label.Credits', icon: 'coins' },
  { section: 'assets', key: 'chat', href: '/app/chat', labelKey: 'label.LLM Chat', icon: 'chat' },
  // The Audio studios light the Audio row while you are inside one.
  { section: 'tools', key: 'audio', href: '/app/music', labelKey: 'app.audio.title', icon: 'music', nav: false },
  { section: 'tools', key: 'audio', href: '/app/text-to-speech', labelKey: 'app.audio.title', icon: 'music', nav: false },
  { section: 'tools', key: 'audio', href: '/app/dialogue', labelKey: 'app.audio.title', icon: 'music', nav: false },
  { section: 'tools', key: 'audio', href: '/app/lip-sync', labelKey: 'app.audio.title', icon: 'music', nav: false },
  { section: 'tools', key: 'audio', href: '/app/performance', labelKey: 'app.audio.title', icon: 'music', nav: false },
  // Hidden from the nav, routes unchanged.
  { section: 'tools', key: 'skills', href: '/app/skills', labelKey: 'label.Studio skills', icon: 'skills', menu: false, nav: false },
  { section: 'tools', key: 'agent', href: '/app/video-agent', labelKey: 'app.nav.videoAgent', hintKey: 'app.nav.videoAgentHint', icon: 'agent', nav: false },
  { section: 'tools', key: 'film', href: '/app/film-studio', labelKey: 'label.Film Studio', hintKey: 'app.nav.filmStudioHint', icon: 'slate', nav: false },
  { section: 'tools', key: 'oddlings', href: '/app/oddlings', labelKey: 'label.Oddlings', icon: 'character', nav: false },
  { section: 'tools', href: '/mcp', labelKey: 'label.MCP', icon: 'plug', menu: false, nav: false },
  { section: 'assets', key: 'projects', href: '/app/projects', labelKey: 'label.Projects', icon: 'folder', flag: 'projects', nav: false },
  { section: 'assets', key: 'templates', href: '/app/templates', labelKey: 'label.Templates', icon: 'template' },
  { section: 'assets', href: '/presets', labelKey: 'label.Templates', icon: 'template', menu: false, nav: false },
  { section: 'assets', href: '/models', labelKey: 'label.Models', icon: 'cube', menu: false, nav: false },
  { section: 'assets', href: '/guides', labelKey: 'label.Guides', icon: 'book', menu: false, nav: false },
].filter((destination) => FILM_STUDIO_ENABLED || destination.key !== 'film'); // ADR-0344

export const STUDIO_HOME = { key: 'explore', href: '/app', labelKey: 'label.Explore', icon: 'home' };

const SECTION_ORDER = ['tools', 'assets'];

function openDestinations(flags) {
  return STUDIO_DESTINATIONS.filter((d) => !d.flag || flags[d.flag]);
}

function shownDestinations(flags) {
  return openDestinations(flags).filter((d) => d.nav !== false);
}

function localise(d, t) {
  const label = d.labelKey.startsWith('label.') ? t.label(d.labelKey.slice(6)) : t(d.labelKey);
  return { ...d, label, ...(d.hintKey ? { hint: t(d.hintKey) } : {}) };
}

// Sidebar: the two groups, flag-gated and nav:false rows removed.
export function studioSidebarSections(t, flags) {
  return SECTION_ORDER.map((id) => ({
    id,
    label: t(`app.nav.side.${id}`),
    items: shownDestinations(flags).filter((d) => d.section === id).map((d) => localise(d, t)),
  }));
}

// Phone menu: Home first, then every destination that is not menu:false.
export function studioMenuItems(t, flags) {
  return [localise(STUDIO_HOME, t), ...shownDestinations(flags).filter((d) => d.menu !== false).map((d) => localise(d, t))];
}

// Public pages whose name repeats a studio row, by that row's key. Each stays in the menu while its row is switched off.
const PUBLIC_TWINS = { '/#explore': 'explore', '/tools': 'tools', '/publish': 'publish' };

// The phone menu under its headings: Home and the tools, the account's own pages, then the public site.
export function studioPhoneMenu(t, flags, browse) {
  const groups = { tools: t('app.nav.studio'), assets: t('app.nav.side.assets') };
  const [home, ...rows] = studioMenuItems(t, flags);
  const studio = [
    { ...home, label: t.label('Home'), group: groups.tools },
    ...rows.map((row) => ({ ...row, group: groups[row.section] })),
  ];
  const keys = new Set(studio.map((row) => row.key));
  // The site list also names Models twice: the first mention of each address wins.
  const seen = new Set(studio.map((row) => row.href));
  const publicRows = browse
    .filter(({ href }) => !keys.has(PUBLIC_TWINS[href]) && !seen.has(href) && seen.add(href))
    .map((row) => ({ ...row, group: t('app.nav.browse') }));
  return [...studio, ...publicRows];
}

// Every route the active lookup should know, including rows the menu omits.
export function studioActiveCandidates(flags) {
  return [STUDIO_HOME, ...openDestinations(flags)].filter((d) => d.key);
}

// ADR-0380 phase 7, behind the `sharedNav` runtime key: one main list on web and phone, the rest under More. The rows
// are the ones above, regrouped, so a destination cannot be in one menu and missing from the other.
const SHARED_MAIN = ['create', 'tools', 'audio', 'editor', 'library'];
const SHARED_MORE = ['canvas', 'publish', 'features', 'smartCut', 'cinema', 'templates', 'brandKit', 'credits', 'chat'];
const SHARED_LABELS = {
  audio: { labelKey: 'app.audio.music.title', hintKey: 'app.nav.musicHint' },
  editor: { labelKey: 'app.nav.editor' },
};

export function sharedSidebarSections(t, flags) {
  const shown = shownDestinations(flags);
  const rows = (list) => list.map((d) => localise({ ...d, ...SHARED_LABELS[d.key] }, t));
  const pick = (keys) => keys.flatMap((key) => shown.filter((d) => d.key === key));
  const listed = new Set([...SHARED_MAIN, ...SHARED_MORE]);
  return [
    { id: 'main', label: t('app.nav.studio'), fixed: true, items: rows(pick(SHARED_MAIN)) },
    // A destination added to the table later is never lost: it joins the end of More.
    { id: 'more', label: t('app.nav.side.more'), items: rows([...pick(SHARED_MORE), ...shown.filter((d) => !listed.has(d.key))]) },
  ];
}

export function sharedMenuItems(t, flags, browse) {
  const [main, more] = sharedSidebarSections(t, flags);
  const grouped = (items, group) => items.map((item) => ({ ...item, group }));
  const studio = [
    { ...STUDIO_HOME, label: t.label('Home'), group: main.label },
    ...grouped(main.items, main.label),
    ...grouped(more.items.filter((d) => d.menu !== false), more.label),
  ];
  // The public list repeats some routes (Models, AI Social Streaming): the first mention of each wins.
  const seen = new Set();
  return [...studio, ...grouped(browse, t('app.nav.browse'))].filter(({ href }) => !seen.has(href) && seen.add(href));
}

// Music pages pass different `active` values ("music", "create", "performance"); here they all light Music.
export function sharedActiveKey(active, pathname, candidates) {
  const byPath = activeStudioDestination(pathname, candidates);
  return byPath === 'audio' ? byPath : active ?? byPath;
}

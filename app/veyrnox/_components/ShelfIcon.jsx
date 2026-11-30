// The coloured icon of a library shelf. Decorative: the button or heading beside it carries the name.
const PATHS = {
  all: <><path d="M4 4h16v16H4z" /><path d="M4 12h16M12 4v16" /></>,
  songs: <><rect x="2" y="5" width="20" height="14" rx="2" /><circle cx="8" cy="11" r="2" /><circle cx="16" cy="11" r="2" /><path d="M10 11h4M7 19l1-3h8l1 3" /></>,
  liked: <path d="M12 20s-8-4.7-8-10.4C4 6.8 6 5 8.2 5c1.6 0 3 .9 3.8 2.3C12.8 5.9 14.2 5 15.8 5 18 5 20 6.8 20 9.6 20 15.3 12 20 12 20Z" />,
  mixes: <path d="M6 4v9m0 4v3M12 4v3m0 4v9M18 4v10m0 4v2M3.5 15h5m1-6h5m1 7h5" />,
  uploads: <path d="M12 15V4m-4 4 4-4 4 4M5 14v6h14v-6" />,
  history: <path d="M4 5v5h5M4.6 10a8 8 0 1 1-.4 4M12 8v4.5l3 2" />,
  hooks: <path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4" />,
  covers: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m3 18 6-5 4 3 4-4 4 4" /></>,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5" />,
  audio: <path d="M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />,
  video: <><rect x="2" y="5" width="20" height="14" rx="1.5" /><circle cx="7" cy="11" r="2.5" /><circle cx="17" cy="11" r="2.5" /><path d="M11 9h2v4h-2zM2 16h20" /></>,
};
const ALIAS = { image: 'covers' };
const HUES = { all: '#2B6FCB', songs: '#6A4CDA', liked: '#C3446A', mixes: '#6A4CDA', uploads: '#167E8F', history: '#1C7B3A', hooks: '#167E8F', covers: '#2B6FCB', trash: '#52525b', audio: '#6A4CDA', video: '#C3446A', image: '#1C7B3A' };

export function ShelfIcon({ name, size = 36 }) {
  return (
    <span aria-hidden="true" data-shelf-icon={name} className="grid shrink-0 place-items-center rounded-lg text-white" style={{ width: size, height: size, background: HUES[name] }}>
      <svg viewBox="0 0 24 24" width={size * 0.6} height={size * 0.6} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{PATHS[ALIAS[name] ?? name]}</svg>
    </span>
  );
}

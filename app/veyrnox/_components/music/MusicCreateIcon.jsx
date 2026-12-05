export function MusicCreateIcon({ name, className = 'h-5 w-5' }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === 'describe' && <><path d="M5 4.5h14v15H5z"/><path d="M8 8h8M8 12h8M8 16h5"/></>}
      {name === 'lyrics' && <><path d="M9 18V6l9-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="15" cy="16" r="3"/></>}
      {name === 'voice' && <><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 10a6 6 0 0 0 12 0M12 16v5M9 21h6"/></>}
      {name === 'genre' && <><path d="M4 12h2l2-6 3 12 3-9 2 3h4"/></>}
      {name === 'mood' && <><circle cx="12" cy="12" r="8"/><path d="M9 10h.01M15 10h.01M8.5 14.5c2.2 2 4.8 2 7 0"/></>}
      {name === 'tempo' && <><path d="M5 18a8 8 0 1 1 14 0"/><path d="m12 14 4-4M8 18h8"/></>}
      {name === 'structure' && <><path d="M5 5h5v5H5zM14 14h5v5h-5z"/><path d="M10 7.5h4a3 3 0 0 1 3 3V14M14 16.5h-4a3 3 0 0 1-3-3V10"/></>}
      {name === 'song' && <><path d="M9 18V6l9-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="15" cy="16" r="3"/></>}
      {name === 'video' && <><rect x="3.5" y="5.5" width="13" height="13" rx="2"/><path d="m16.5 10 4-2v8l-4-2z"/></>}
      {name === 'discover' && <><circle cx="12" cy="12" r="8"/><path d="m14.8 9.2-1.6 4-4 1.6 1.6-4z"/></>}
      {name === 'instruments' && <><path d="M5 18V7l11-3v11"/><circle cx="5" cy="18" r="2.5"/><circle cx="16" cy="15" r="2.5"/><path d="M5 10l11-3"/></>}
      {name === 'library' && <><path d="M4 5.5h6l2 2h8v11H4z"/><path d="M8 12h8M8 15h5"/></>}
      {name === 'albums' && <><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 4v3M20 12h-3M12 20v-3M4 12h3"/></>}
      {name === 'playlists' && <><path d="M5 7h9M5 11h9M5 15h6"/><path d="M17 9v8"/><circle cx="14.5" cy="17" r="2.5"/></>}
      {name === 'beats' && <><path d="M3 12h3l2-6 3 12 3-9 2 3h5"/></>}
      {name === 'labs' && <><path d="M9 3h6M10 3v5l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3"/><path d="M8 15h8"/></>}
      {name === 'studio' && <><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="7" cy="18" r="2"/></>}
      {name === 'back' && <path d="m15 6-6 6 6 6"/>}
      {name === 'spark' && <><path d="m12 3 1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z"/><path d="m18 15 .8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z"/></>}
      {name === 'chevron' && <path d="m7 9 5 5 5-5"/>}
      {name === 'aspect' && <><path d="M8 4H4v4M16 4h4v4M20 16v4h-4M4 16v4h4"/><path d="M8 12h8"/></>}
      {name === 'quality' && <><path d="M5 5h14v14H5z"/><path d="M8 15.5V8.5h3a2 2 0 0 1 0 4H8M16 8.5v7M14.5 10l1.5-1.5L17.5 10"/></>}
      {name === 'captions' && <><rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M10 10H8.5a2 2 0 0 0 0 4H10M16 10h-1.5a2 2 0 0 0 0 4H16"/></>}
      {name === 'privacy' && <><circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4a13 13 0 0 1 0 16M12 4a13 13 0 0 0 0 16"/></>}
      {name === 'timer' && <><circle cx="12" cy="13" r="7"/><path d="M12 9v4l2.5 1.5M9 3h6"/></>}
      {name === 'character' && <><circle cx="12" cy="8" r="3"/><path d="M6 20a6 6 0 0 1 12 0"/></>}
      {name === 'shots' && <><rect x="3.5" y="5" width="7" height="14" rx="1.5"/><rect x="13.5" y="5" width="7" height="14" rx="1.5"/><path d="M6 9h2M16 9h2M6 13h2M16 13h2"/></>}
    </svg>
  );
}

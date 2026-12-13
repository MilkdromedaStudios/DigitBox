// Inline stroke icons for the hub chrome. 24×24 grid, currentColor.

const PATHS = {
  roblox: <path fill="currentColor" stroke="none" fillRule="evenodd" d="M6 2 22 6 18 22 2 18 6 2ZM10 9l-1 5 5 1 1-5-5-1Z" />,
  // A Minecraft-style grass block: green top, dirt sides, a jagged grass
  // fringe and a few darker pixels. Its own colours, like a game's logo.
  minecraft: (
    <g stroke="none">
      <path fill="#7ccf3f" d="M12 2.5 21 7l-9 4.5L3 7z" />
      <path fill="#9a6532" d="M3 7l9 4.5v10L3 17z" />
      <path fill="#7a4d24" d="M21 7l-9 4.5v10l9-4.5z" />
      <path fill="#5fae2e" d="M3 7l9 4.5V14l-1.5-.75V15l-1.5-.75V12.5L7.5 11.75v1.5L6 12.5v-1.75L4.5 10v1.25L3 10.5z" />
      <path fill="#4c9424" d="M21 7l-9 4.5V14l1.5-.75V15l1.5-.75V12.5l1.5-.75v1.5l1.5-.75v-1.75l1.5-.75v1.25l1.5-.75z" />
      <path fill="#6b4220" d="M5 14.5l1.5.75v1.5L5 16zM9 17.5l1.5.75v1.5L9 19z" />
      <path fill="#5a3818" d="M16 15.5l1.5-.75v1.5l-1.5.75zM18 15.5l1.5-.75v1.5l-1.5.75zM13.5 18.5l1.5-.75v1.5l-1.5.75z" />
      <path fill="#a6e05a" d="M12 4.5l2 1-2 1-2-1zM16.5 6.25l1.5.75-1.5.75L15 7z" />
      <path fill="none" stroke="rgba(0,0,0,.35)" strokeWidth=".7" d="M12 2.5 21 7v10l-9 4.5L3 17V7z" />
    </g>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>
  ),
  home: <path d="M3.5 10.5 12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z" />,
  shorts: (
    <>
      <path d="M14.6 3.4 7.1 7.8a3.4 3.4 0 0 0 0 5.9l.9.5-.9.5a3.4 3.4 0 0 0 3.4 5.9l7.5-4.4a3.4 3.4 0 0 0 0-5.9l-.9-.5.9-.5a3.4 3.4 0 0 0-3.4-5.9z" />
      <path d="M10.5 9.6v4.8l4-2.4z" fill="currentColor" stroke="none" />
    </>
  ),
  games: (
    <>
      <path d="M7 7.5h10a4.5 4.5 0 0 1 4.4 5.4l-.6 3a2.8 2.8 0 0 1-4.9 1.2L14.4 15H9.6l-1.5 2.1a2.8 2.8 0 0 1-4.9-1.2l-.6-3A4.5 4.5 0 0 1 7 7.5z" />
      <path d="M8 10.5v3M6.5 12h3" />
      <path d="M15.5 11h.01M17.5 13h.01" strokeWidth="2.6" />
    </>
  ),
  videos: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3.5" />
      <path d="M10.2 9.3v5.4l4.6-2.7z" fill="currentColor" stroke="none" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  history: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" />
      <path d="M3.5 3.5v5h5M12 7.5V12l3 2" />
    </>
  ),
  heart: <path d="M12 20s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" />,
  heartFill: <path d="M12 20s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" fill="currentColor" />,
  posts: <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H9l-5 4z" />,
  pro: <path d="m3.5 8 4.2 4 4.3-7 4.3 7 4.2-4-1.8 11H5.3z" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  shield: <path d="M12 3.5 19.5 6v5.6c0 4.7-3.2 7.8-7.5 8.9-4.3-1.1-7.5-4.2-7.5-8.9V6z" />,
  grid: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.2" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.2" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.2" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.2" />
    </>
  ),
  gridCompact: (
    <>
      <rect x="3" y="3" width="4.5" height="4.5" rx=".6" />
      <rect x="9.75" y="3" width="4.5" height="4.5" rx=".6" />
      <rect x="16.5" y="3" width="4.5" height="4.5" rx=".6" />
      <rect x="3" y="9.75" width="4.5" height="4.5" rx=".6" />
      <rect x="9.75" y="9.75" width="4.5" height="4.5" rx=".6" />
      <rect x="16.5" y="9.75" width="4.5" height="4.5" rx=".6" />
      <rect x="3" y="16.5" width="4.5" height="4.5" rx=".6" />
      <rect x="9.75" y="16.5" width="4.5" height="4.5" rx=".6" />
      <rect x="16.5" y="16.5" width="4.5" height="4.5" rx=".6" />
    </>
  ),
    list: <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />,
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  share: <path d="m14 5 6 6-6 6M20 11H10a6 6 0 0 0-6 6v2" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  back: <path d="M15 5l-7 7 7 7" />,
  chevron: <path d="m9 5 7 7-7 7" />,
  login: <path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M9.5 16.5 14 12 9.5 7.5M14 12H4" />,
  logout: <path d="M10 20H5.5A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4H10M15.5 16.5 20 12l-4.5-4.5M20 12H10" />,
  cloud: <path d="M7.5 18.5h9.5a4 4 0 0 0 .6-8 6 6 0 0 0-11.4 1.4 3.3 3.3 0 0 0 1.3 6.6z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  upload: <path d="M12 15.5V4.5m-4.5 4.5L12 4.5 16.5 9M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15" />,
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  trash: <path d="M4.5 7h15M10 4h4M6.5 7l1 12.5a1 1 0 0 0 1 .9h7a1 1 0 0 0 1-.9l1-12.5" />,
  ai: (
    <>
      <path d="M10 3.5 11.6 8a3 3 0 0 0 1.9 1.9l4.5 1.6-4.5 1.6a3 3 0 0 0-1.9 1.9L10 19.5 8.4 15a3 3 0 0 0-1.9-1.9L2 11.5l4.5-1.6A3 3 0 0 0 8.4 8z" />
      <path d="M18.5 3v4M16.5 5h4M18 16.5v3M16.5 18h3" />
    </>
  ),
  send: <path d="M12 19V5M6 11l6-6 6 6" />,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" stroke="none" />,
  download: <path d="M12 4.5v11m-4.5-4.5 4.5 4.5 4.5-4.5M5 19.5h14" />,
  file: (
    <>
      <path d="M13.5 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
      <path d="M13.5 3.5v5h5M9 13h6M9 16.5h4" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5z" />
    </>
  ),
  reload: <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4.2h-4.2" />,
  expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  community: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
      <circle cx="17" cy="9" r="2.4" />
      <path d="M16 14.6c2.3-.3 4 1.2 4.5 4.4" />
    </>
  ),
  studio: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="m9.5 10-2.5 2.5 2.5 2.5M14.5 10l2.5 2.5-2.5 2.5M3 8h18" />
    </>
  ),
  support: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="3.5" />
      <path d="m6 6 3.5 3.5M18 6l-3.5 3.5M6 18l3.5-3.5M18 18l-3.5-3.5" />
    </>
  ),
  code: <path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4.5l-3 15" />,
  flag: <path d="M5 21V4m0 0h11l-2 4 2 4H5" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
};

export default function Icon({ name, size = 24, className = "", strokeWidth = 1.8 }) {
  return (
    <svg
      className={"hub-icon " + className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name] || null}
    </svg>
  );
}

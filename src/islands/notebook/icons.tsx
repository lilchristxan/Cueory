import type { ReactNode } from 'react';

/** The notebook's outline icons: 24 by 24, two-pixel line, drawn in the text colour. Always decorative; buttons carry the name. */
const paths: Record<string, ReactNode> = {
  sidebar: (<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>),
  search: (<><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  page: (<><path d="M7 3h8l4 4v14H7z" /><path d="M14 3v5h5" /></>),
  notebook: (<><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 3v18M12.5 8h3.5" /></>),
  down: <path d="M6 9l6 6 6-6" />,
  right: <path d="M9 5l7 7-7 7" />,
  left: <path d="M15 5l-7 7 7 7" />,
  dots: (<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></g>),
  grip: (<g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.7" /><circle cx="15" cy="6" r="1.7" /><circle cx="9" cy="12" r="1.7" /><circle cx="15" cy="12" r="1.7" /><circle cx="9" cy="18" r="1.7" /><circle cx="15" cy="18" r="1.7" /></g>),
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  duplicate: (<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M4 16V6a2 2 0 0 1 2-2h10" /></>),
  turn: <path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5" />,
  up: <path d="M12 19V5M5 12l7-7 7 7" />,
  moveDown: <path d="M12 5v14M5 12l7 7 7-7" />,
  move: <path d="M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4" />,
  account: (<><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>),
  undo: <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  rename: <path d="M4 20h4L19 9l-4-4L4 16z" />,
  folder: <path d="M3 7h6l2 2h10v10H3z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  text: <path d="M5 7h14M5 12h14M5 17h9" />,
  bullet: (<><circle cx="5" cy="7" r="1" /><circle cx="5" cy="12" r="1" /><circle cx="5" cy="17" r="1" /><path d="M10 7h10M10 12h10M10 17h10" /></>),
  number: <path d="M4 5.5l1.5-1v5M4 14.5h3l-3 4h3M10 7h10M10 12h10M10 17h10" />,
  todo: (<><rect x="4" y="5" width="6" height="6" rx="1.5" /><path d="M13 8h7M4 15h6v4H4zM13 17h7" /></>),
  toggle: (<><path d="M5 7l4 3-4 3z" fill="currentColor" /><path d="M12 10h8M12 16h8" /></>),
  quote: <path d="M7 7h4v4c0 3-1 5-4 6M15 7h4v4c0 3-1 5-4 6" />,
  divider: <path d="M4 12h16" />,
  picture: (<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M21 16l-5-5-8 8" /></>),
  cueory: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  bold: <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />,
  italic: <path d="M10 5h8M6 19h8M14 5l-4 14" />,
  underline: <path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" />,
  strike: <path d="M5 12h14M16 7a4 3 0 0 0-4-2c-2.5 0-4 1-4 3 0 1.5 1 2.5 4 4M8 17a4 3 0 0 0 4 2c2.5 0 4-1 4-3" />,
  highlight: <path d="M9 11l4 4M5 19l4-1 10-10-3-3L6 15zM13 6l4 4" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 20 }: { name: IconName | string; size?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="nb-icon">
      {paths[name]}
    </svg>
  );
}

/** The icon beside each block in the add and turn-into menus; headings show their size instead of a picture. */
export function blockGlyph(kind: string): ReactNode {
  if (kind === 'h1' || kind === 'h2' || kind === 'h3') return <span className="nb-glyph-text">{kind.toUpperCase()}</span>;
  return <Icon name={kind} />;
}

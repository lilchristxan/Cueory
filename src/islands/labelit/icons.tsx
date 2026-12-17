/** The outline icons the rendering draws (24 px grid, round strokes). They are decoration: every button names itself. */
const paths = {
  back: <path d="M15 5l-7 7 7 7" />,
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  select: <path d="M6 4l11 7-5 1.5L9.5 18z" />,
  rect: <rect x="4" y="6" width="16" height="12" rx="1.5" />,
  ellipse: <ellipse cx="12" cy="12" rx="8" ry="6" />,
  polygon: <path d="M12 4l8 6-3 9H7l-3-9z" />,
  text: <path d="M5 6h14M12 6v13M9 19h6" />,
  group: (
    <>
      <rect x="3" y="3" width="11" height="11" rx="1.5" />
      <rect x="10" y="10" width="11" height="11" rx="1.5" />
    </>
  ),
  ungroup: (
    <>
      <rect x="3" y="3" width="9" height="9" rx="1.5" />
      <rect x="12" y="12" width="9" height="9" rx="1.5" />
    </>
  ),
  undo: (
    <>
      <path d="M9 5L4 10l5 5" />
      <path d="M4 10h9a6 6 0 010 10h-3" />
    </>
  ),
  redo: (
    <>
      <path d="M15 5l5 5-5 5" />
      <path d="M20 10h-9a6 6 0 000 10h3" />
    </>
  ),
  delete: <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />,
  minus: <path d="M5 12h14" />,
  plus: <path d="M12 5v14M5 12h14" />,
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {paths[name]}
    </svg>
  );
}

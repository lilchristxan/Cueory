import type { ReactNode } from 'react';

/** The organizer's icons, drawn on a 24 x 24 grid in the approved renderings (1.75 stroke, round caps). */
const PATHS: Record<string, ReactNode> = {
  back: <path d="M15 5l-7 7 7 7" />,
  select: <path d="M6 3l12 7-5.5 1.8L10.5 17z" />,
  connect: <path d="M6 18L18 6M10 6h8v8" />,
  box: <rect x="4" y="6" width="16" height="12" rx="1" />,
  rounded: <rect x="4" y="6" width="16" height="12" rx="5" />,
  circle: <circle cx="12" cy="12" r="8" />,
  diamond: <path d="M12 3l9 9-9 9-9-9z" />,
  note: <path d="M5 4h14v11l-5 5H5z M14 20v-5h5" />,
  text: <path d="M5 6h14M12 6v13M9 19h6" />,
  table: (<><rect x="4" y="5" width="16" height="14" rx="1" /><path d="M4 10h16M10 5v14" /></>),
  panel: (<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></>),
  undo: <path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" />,
  redo: <path d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" />,
  minus: <path d="M6 12h12" />,
  plus: <path d="M12 6v12M6 12h12" />,
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  upload: <path d="M12 15V4M7 9l5-5 5 5M5 20h14" />,
  dashed: <path d="M4 12h3.5M10.5 12h3M16.5 12h3.5" />,
  solid: <path d="M4 12h16" />,
  'arrow-filled': <path d="M4 12h14M13 7l5 5-5 5" />,
  'arrow-open': <path d="M4 12h15M14 7l5 5-5 5" />,
  'arrow-none': <path d="M4 12h16" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  add: (<><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M12 8v8M8 12h8" /></>),
  colour: (<><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 010 16z" fill="currentColor" /></>),
  duplicate: (<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" /></>),
  delete: <path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13" />,
  forward: (<><rect x="3" y="3" width="11" height="11" rx="1.5" /><rect x="10" y="10" width="11" height="11" rx="1.5" fill="currentColor" /></>),
  backward: (<><rect x="3" y="3" width="11" height="11" rx="1.5" fill="currentColor" /><rect x="10" y="10" width="11" height="11" rx="1.5" /></>),
  more: (<><circle cx="5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="19" cy="12" r="1.6" fill="currentColor" /></>),
  grip: (<><circle cx="9" cy="7" r="1.4" fill="currentColor" /><circle cx="15" cy="7" r="1.4" fill="currentColor" /><circle cx="9" cy="12" r="1.4" fill="currentColor" /><circle cx="15" cy="12" r="1.4" fill="currentColor" /><circle cx="9" cy="17" r="1.4" fill="currentColor" /><circle cx="15" cy="17" r="1.4" fill="currentColor" /></>),
  outline: <path d="M5 6h2M10 6h9M5 12h2M10 12h9M5 18h2M10 18h9" />,
  template: (<><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>),
  arrow: <path d="M4 12h14M13 7l5 5-5 5" />,
};

export function Icon({ name, size = 24, stroke = 1.75 }: { name: string; size?: number; stroke?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}

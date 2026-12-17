/** Line icons of the math course screens (24 × 24 grid, drawn with a round 1.8 stroke), from the approved boards. */
export const mathIcons = {
  back: 'M15 5l-7 7 7 7',
  menu: 'M4 7h16M4 12h16M4 17h16',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5h.01',
  notes: 'M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h6',
  step: 'M7 6h10M4 12h16M7 18h10',
  measure: 'M18 3l3 3M16.5 4.5l3 3M15 6l-9 9-2 5 5-2 9-9zM9 12l3 3',
  safe: 'M12 3l8 3v6c0 4.5-3.5 8-8 9-4.5-1-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5',
  cards: 'M7 4h12v14H7zM4 7v13h12',
  learn: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM8 12.5l3 3 5-6',
  label: 'M3 12V4h8l10 10-8 8zM7.5 6.5v2',
  sheet: 'M7 9V3h10v6M7 18H4v-7h16v7h-3M7 14h10v7H7z',
  user: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM4 21a8 8 0 0 1 16 0',
  minus: 'M5 12h14',
  alert: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  print: 'M7 9V3h10v6M7 18H4v-7h16v7h-3M7 14h10v7H7z',
} as const;
export type MathIconName = keyof typeof mathIcons;

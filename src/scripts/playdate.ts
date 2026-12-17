import { localDay } from '../islands/gameresults';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/**
 * The /play hub's date. The site is built ahead of time, so a date written at build time would
 * show the build day to every visitor; this fills it from the visitor's own clock instead. One local Date gives both
 * the words ("sunday, november 1") and the machine-readable value ("2026-11-01", the same local day the game cards use), so the
 * two never disagree.
 */
export function showPlayDate(root: ParentNode, now: Date = new Date()): void {
  const holder = root.querySelector<HTMLElement>('[data-play-date]');
  const time = holder?.querySelector('time');
  if (!holder || !time) return;
  time.dateTime = localDay(now);
  time.textContent = `${DAYS[now.getDay()]}, ${MONTHS[now.getMonth()]} ${now.getDate()}`;
  holder.hidden = false;
}

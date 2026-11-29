/**
 * "Next for you" on the nursing math course and unit pages: one icon button to the lesson the adaptive guide suggests,
 * worked out on this device from the answers saved in cueory-adaptive. No sentences: the name is for screen readers.
 * Rendered only in the browser (client:only), since what is saved is read from this browser.
 */
import { useEffect, useState } from 'react';
import { mathIcons } from '../math/icons';
import { clockFor, lessonHref, mathGuide } from '../math/adaptive';
import { readAdaptive } from '../scripts/adaptivestore';
import { browserStorage } from '../scripts/storage';
import type { MapUnit } from './lessonmap';

interface Props {
  units: MapUnit[];
  /** Guide only this unit (a unit page). Left out on the course page. */
  unit?: string;
  /** What each lesson offers, as "activity|item" ids (no question content), so a used-up lesson is passed over. */
  items?: Record<string, string[]>;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export default function MathNextForYou({ units, unit, items }: Props) {
  const [next, setNext] = useState<{ href: string; title: string } | null>(null);

  useEffect(() => {
    const storage = browserStorage();
    const refresh = () => {
      const record = readAdaptive(storage);
      const pick = mathGuide(units, record, clockFor(new Date()), unit, items).recommended;
      const href = pick ? lessonHref(pick.lesson, record, items) : undefined;
      setNext(pick && href ? { href, title: pick.title } : null);
    };
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [units, unit, items]);

  if (!next) return null;
  return (
    <a href={next.href} className="mc-ibtn" aria-label={`Next for you: ${capital(next.title)}`} data-testid="math-next-for-you" data-next={next.href}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d={mathIcons.learn} />
      </svg>
    </a>
  );
}

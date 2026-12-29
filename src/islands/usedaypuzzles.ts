import { useEffect, useState } from 'react';
import { dayPuzzles, hasDayPuzzles, type DayFeed } from './dailypuzzle';

/**
 * A game's puzzles for today (D-61): undefined while the database is asked, then the samples with today's real puzzle
 * beside them when there is one. A page with no database to ask, or no feed, gets its samples straight away. A game that
 * stays open past midnight passes a new `day` to ask again; it keeps what it has until the answer comes.
 */
export function useDayPuzzles<T>(feed: DayFeed | undefined, samples: T[], day = 0): T[] | undefined {
  const [puzzles, setPuzzles] = useState<T[] | undefined>(() => (feed && hasDayPuzzles() ? undefined : samples));
  useEffect(() => {
    let current = true;
    if (feed && hasDayPuzzles()) void dayPuzzles(feed, samples).then((list) => { if (current) setPuzzles(list); });
    return () => { current = false; };
  }, [day]);
  return puzzles;
}

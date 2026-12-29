import { useEffect, useState } from 'react';
import { dayPuzzles, hasDayPuzzles, type DayFeed } from './dailypuzzle';

/**
 * A game's puzzles for today (D-61): undefined while the database is asked, then the samples with today's real puzzle
 * beside them when there is one. A build with no database, or no feed to ask, gets its samples straight away.
 */
export function useDayPuzzles<T>(feed: DayFeed | undefined, samples: T[]): T[] | undefined {
  const [puzzles, setPuzzles] = useState<T[] | undefined>(feed && hasDayPuzzles ? undefined : samples);
  useEffect(() => {
    if (feed && hasDayPuzzles) void dayPuzzles(feed, samples).then(setPuzzles);
  }, []);
  return puzzles;
}

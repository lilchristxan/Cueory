/** Saves answered med math practice questions to the on-device adaptive store (src/math/adaptive.ts). Nothing is sent anywhere. */
import { useCallback, useEffect, useRef } from 'react';
import { verdict, type ChoiceState } from '../lib/math-board/choices';
import { recordPractice } from '../math/adaptive';
import { browserStorage } from '../scripts/storage';
import type { ActivityNav } from './mathnav';

/** Returns a function that records one right or wrong answer for this question. Blocked storage just remembers nothing. */
export function useRecordAnswer(nav: ActivityNav, activity: string, item: string, options?: number) {
  return useCallback(
    (correct: boolean) => {
      // The pre-test takes the answer itself and saves it all at once at the end; practice saves it now.
      if (nav.record) nav.record(activity, item, correct, options);
      else recordPractice(browserStorage(), nav.module, activity, item, correct, options);
    },
    [nav.module, nav.record, activity, item, options],
  );
}

/** Records a multiple-choice answer once, when it is submitted (by button or by key). A page opened already answered records nothing. */
export function useRecordChoice(nav: ActivityNav, activity: string, item: string, state: ChoiceState, rightIndex: number, options: number) {
  const record = useRecordAnswer(nav, activity, item, options);
  const was = useRef(state.submitted);
  useEffect(() => {
    if (state.submitted && !was.current) record(verdict(state, rightIndex) === 'right');
    was.current = state.submitted;
  }, [state, rightIndex, record]);
}

import type { ComponentProps } from 'react';
import QuestionsPlayer from './QuestionsPlayer';
import { BoxFlagContext } from './QuestionParts';

/**
 * The pre-test's question player, without the flag box. UnitPretest loads this module only once the questions are ready
 * (signed-in students), so the player is not part of the page's initial JavaScript (docs/PERFORMANCE.md).
 */
export default function PretestPlayer(props: ComponentProps<typeof QuestionsPlayer>) {
  return (
    <BoxFlagContext.Provider value={false}>
      <QuestionsPlayer {...props} surface="unit-pretest" />
    </BoxFlagContext.Provider>
  );
}

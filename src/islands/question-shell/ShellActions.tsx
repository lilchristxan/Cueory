import { createContext, useContext, type ReactNode } from 'react';
import FlagMount from '../FlagMount';
import { ReadAloudButton } from '../QuestionParts';

/** False when the page already owns a flag, leaving one flag per question. */
export const BoxFlagContext = createContext(true);

/** The page question's bottom row. Keep its original markup and order during migration. */
export function ShellActions({ speech, page, children }: { speech: string; page?: string; children?: ReactNode }) {
  const boxFlag = useContext(BoxFlagContext);
  return (
    <div className="relative mt-stack flex flex-wrap items-center gap-2 border-t border-line pt-4 [&_[data-testid=flag-form]]:static" role="group" aria-label="Question actions" data-testid="question-actions">
      {children}
      {speech.trim() !== '' && <ReadAloudButton text={speech} />}
      {boxFlag && (
        <FlagMount page={page ?? (typeof window === 'undefined' ? '/' : window.location.pathname)} variant="icon" opens="down" />
      )}
    </div>
  );
}

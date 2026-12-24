import { createContext, useContext, type ReactNode } from 'react';
import FlagMount from '../FlagMount';
import { ReadAloudButton } from '../QuestionParts';

/** False when the page already owns a flag, leaving one flag per question. */
export const BoxFlagContext = createContext(true);

type PageActions = { layout?: 'page'; speech: string; page?: string; children?: ReactNode };
type FullActions = {
  layout: 'full';
  readAloud?: ReactNode;
  extraActions?: ReactNode;
  flag: ReactNode;
  primary: ReactNode;
  afterPrimary?: ReactNode;
  skip?: ReactNode;
};

/** Both question layouts keep their original action markup and order during migration. */
export function ShellActions(props: PageActions | FullActions) {
  if (props.layout === 'full') {
    return (
      <div className="mb-actions" data-testid="box-actions">
        <span className="mb-sample" data-testid="sample-label">Sample, held for nurse review</span>
        {props.readAloud}
        {props.extraActions}
        {props.flag}
        {props.primary}
        {props.afterPrimary}
        {props.skip}
      </div>
    );
  }
  return <PageShellActions {...props} />;
}

function PageShellActions({ speech, page, children }: PageActions) {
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

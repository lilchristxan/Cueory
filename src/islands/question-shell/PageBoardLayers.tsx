/**
 * The board's layers for the study pages, loaded after the page opens (QuestionBoard.tsx imports this file lazily, so the
 * board's code is not part of a study page's first load). Adds the small cluster at the top right (hide tools, tachyyy and,
 * only on math questions, the calculator) to the shared layers.
 */
import type { RefObject } from 'react';
import type { CalcState } from '../../lib/math-board/calculator';
import BoardLayers from '../BoardLayers';
import { CalculatorPanel, usePanels } from '../ScratchBoardPanels';
import { IconButton, TachyyyTile } from '../ScratchBoardParts';
import PracticeMoreMenu from '../PracticeMoreMenu';

export interface QuestionBoardOptions {
  /** Show the calculator button and panel. Only for math questions. */
  calculator?: boolean;
  /** The calculator's opening entry, as on the math pages. */
  startCalc?: CalcState | undefined;
}

interface Props extends QuestionBoardOptions {
  rootRef: RefObject<HTMLDivElement | null>;
  boxRef: RefObject<HTMLDivElement | null>;
  marksRef: RefObject<HTMLDivElement | null>;
  questionKey?: string | number;
}

export default function PageBoardLayers({ calculator = false, startCalc, questionKey, rootRef, boxRef, marksRef }: Props) {
  const { panel, setPanel, calc, setCalc, toggle } = usePanels(calculator ? startCalc : undefined);
  return (
    <BoardLayers
      layout="page"
      questionKey={questionKey}
      rootRef={rootRef}
      boxRef={boxRef}
      marksRef={marksRef}
      onFocusChange={(f) => { if (f) setPanel(null); }}
      top={({ focus, toggleFocus, race, clock, toggleRace }) => (
        <div className="mb-top qb-top" data-testid="board-top">
          {clock ? <output className="mb-clock" aria-label="Time on this question" data-testid="race-clock">{clock}</output> : null}
          <IconButton icon="eye" label="Hide the tools for a clean board" pressed={focus} onClick={toggleFocus} testId="focus" hidePhone />
          {calculator ? <IconButton icon="calc" label="Calculator" pressed={panel === 'calc'} onClick={toggle('calc')} testId="calc-button" /> : null}
          <IconButton label="tachyyy mode: race the clock" variant="tach" pressed={race !== null} onClick={toggleRace} testId="tachyyy-button" hidePhone><TachyyyTile /></IconButton>
          <PracticeMoreMenu focus={focus} toggleFocus={toggleFocus} race={race} toggleRace={toggleRace} />
        </div>
      )}
      panels={({ focus }) => (
        <>
          {calculator && panel === 'calc' && !focus ? <CalculatorPanel calc={calc} setCalc={setCalc} onClose={() => setPanel(null)} /> : null}
        </>
      )}
    />
  );
}

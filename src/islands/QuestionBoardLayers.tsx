/**
 * The board's layers for the study pages, loaded after the page opens (QuestionBoard.tsx imports this file lazily, so the
 * board's code is not part of a study page's first load). Adds the small cluster at the top right (hide tools, tachyyy and,
 * only on math questions, the calculator and the rounding settings) to the shared layers.
 */
import type { RefObject } from 'react';
import type { CalcState } from '../lib/math-board/calculator';
import type { RoundingApi } from './mathrounding';
import BoardLayers from './BoardLayers';
import { CalculatorPanel, RoundingPanel, usePanels } from './ScratchBoardPanels';
import { IconButton, TachyyyTile } from './ScratchBoardParts';

export interface QuestionBoardOptions {
  /** Show the calculator button and panel. Only for math questions. */
  calculator?: boolean;
  /** Show the rounding-settings button and panel (math questions only): the page's own rounding choices. */
  rounding?: RoundingApi | undefined;
  /** The calculator's opening entry, as on the math pages. */
  startCalc?: CalcState | undefined;
}

interface Props extends QuestionBoardOptions {
  rootRef: RefObject<HTMLDivElement | null>;
  boxRef: RefObject<HTMLDivElement | null>;
  marksRef: RefObject<HTMLDivElement | null>;
}

export default function QuestionBoardLayers({ calculator = false, rounding, startCalc, rootRef, boxRef, marksRef }: Props) {
  const { panel, setPanel, calc, setCalc, toggle } = usePanels(calculator ? startCalc : undefined);
  return (
    <BoardLayers
      layout="page"
      rootRef={rootRef}
      boxRef={boxRef}
      marksRef={marksRef}
      onFocusChange={(f) => { if (f) setPanel(null); }}
      top={({ focus, toggleFocus, race, clock, toggleRace }) => (
        <div className="mb-top qb-top" data-testid="board-top">
          {clock ? <output className="mb-clock" aria-label="Time on this question" data-testid="race-clock">{clock}</output> : null}
          <IconButton icon="eye" label="Hide the tools for a clean board" pressed={focus} onClick={toggleFocus} testId="focus" />
          {calculator ? <IconButton icon="calc" label="calculator" pressed={panel === 'calc'} onClick={toggle('calc')} testId="calc-button" /> : null}
          {rounding ? <IconButton icon="sliders" label="Rounding settings" pressed={panel === 'set'} onClick={toggle('set')} testId="rounding-button" /> : null}
          <IconButton label="tachyyy mode: race the clock" variant="tach" pressed={race !== null} onClick={toggleRace} testId="tachyyy-button"><TachyyyTile /></IconButton>
        </div>
      )}
      panels={({ focus }) => (
        <>
          {calculator && panel === 'calc' && !focus ? <CalculatorPanel calc={calc} setCalc={setCalc} onClose={() => setPanel(null)} /> : null}
          {rounding && panel === 'set' && !focus ? <RoundingPanel rounding={rounding} onClose={() => setPanel(null)} /> : null}
        </>
      )}
    />
  );
}

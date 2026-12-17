import { useState } from 'react';
import { NAME_DATE_ROWS, bankRowsFor, blankWidth, blanksOf, paginate, practiceLines, splitBank, wordBank, type Line } from './model';
import { Icon } from './icons';
import { useModal } from './dialog';

interface Props {
  title: string;
  lines: Line[];
  onClose: () => void;
  /** The control to focus when the dialog closes, when the one that opened it is gone by then (a menu item). */
  returnFocus?: HTMLElement | null;
}

const named = (title: string) => title.trim() || 'Fill-in';

/** One printed blank: a rule as wide as the word plus two characters. Its width goes in as a custom property. */
function Rule({ word, answer }: { word: string; answer: boolean }) {
  return (
    <span
      className={answer ? 'fi-rule fi-rule-answer' : 'fi-rule'}
      ref={(el) => el?.style.setProperty('--fi-ch', String(blankWidth(word)))}
    >
      {answer ? word : null}
    </span>
  );
}

function Row({ line, number, answer }: { line: Line; number: number; answer: boolean }) {
  return (
    <div className="fi-sheet-row">
      <span className="fi-sheet-num">{number}.</span>
      <div>
        {line.segs.map((seg, i) => (seg.kind === 'text' ? <span key={i}>{seg.text}</span> : <Rule key={i} word={seg.word} answer={answer} />))}
      </div>
    </div>
  );
}

/**
 * The printed set. The worksheet pages come first and the answer key is always the last page, with a page break before it.
 * On screen the pages are shown small in the print dialog; the print stylesheet (fillin.css) turns them into full pages.
 */
export function PrintPages({ title, lines, answerKey: withKey, bank, nameDate }: { title: string; lines: Line[]; answerKey: boolean; bank: boolean; nameDate: boolean }) {
  const name = named(title);
  const words = bank ? wordBank(lines) : [];
  const bankGroups = splitBank(words);
  const bankRows = (bankGroups.length ? bankGroups : [[]]).map((group, i) => bankRowsFor(group) + (i === 0 && nameDate ? NAME_DATE_ROWS : 0));
  const sheetPages = paginate(lines, { bankRows });
  const keyPages = paginate(lines, { bankRows: 0, answers: true });
  const total = sheetPages.length + (withKey ? keyPages.length : 0);
  let counter = 0;
  const numberOf = new Map(lines.map((line, i) => [line.id, i + 1]));

  const footer = (page: number) => (
    <div className="fi-sheet-foot"><span>{name}</span><span>Page {page} of {total}</span></div>
  );

  return (
    <div className="fi-print" data-testid="fi-print">
      {sheetPages.map((page, pageIndex) => {
        counter += 1;
        return (
          <div className="fi-thumb" key={`s${pageIndex}`}>
            <section className="fi-page" data-kind="sheet" aria-label={`Page ${counter}`}>
              <div className="fi-sheet-head">
                <img className="fi-sheet-logo" src="/brand/v1/emblem-light-192.png" alt="Cueory" width={192} height={214} loading="lazy" decoding="async" />
                <div className="fi-sheet-title">{name}</div>
                {nameDate && pageIndex === 0 ? (
                  <div className="fi-sheet-fields">
                    <div className="fi-sheet-field">Name<span className="fi-sheet-line" /></div>
                    <div className="fi-sheet-field">Date<span className="fi-sheet-line" /></div>
                  </div>
                ) : null}
              </div>
              <div className="fi-sheet-rule" />
              {bankGroups[pageIndex] ? (
                <div className="fi-bank"><span className="fi-bank-label">Word bank</span>{bankGroups[pageIndex]!.map((word) => <span key={word}>{word}</span>)}</div>
              ) : null}
              <div className="fi-sheet-body">
                {page.map((line) => <Row key={line.id} line={line} number={numberOf.get(line.id)!} answer={false} />)}
              </div>
              {footer(counter)}
            </section>
          </div>
        );
      })}
      {withKey
        ? keyPages.map((page, pageIndex) => {
            counter += 1;
            return (
              <div className="fi-thumb" key={`k${pageIndex}`}>
                <section className="fi-page fi-page-key" data-kind="key" aria-label={`Answer key, page ${counter}`}>
                  <div className="fi-sheet-head">
                    <img className="fi-sheet-logo" src="/brand/v1/emblem-light-192.png" alt="Cueory" width={192} height={214} loading="lazy" decoding="async" />
                    <div className="fi-sheet-title">{name} - answer key</div>
                  </div>
                  <div className="fi-sheet-rule" />
                  <div className="fi-sheet-body">
                    {page.map((line) => <Row key={line.id} line={line} number={numberOf.get(line.id)!} answer />)}
                  </div>
                  {footer(counter)}
                </section>
              </div>
            );
          })
        : null}
    </div>
  );
}

export function PrintDialog({ title, lines, onClose, returnFocus }: Props) {
  const [withKey, setKey] = useState(true);
  const [bank, setBank] = useState(true);
  const [nameDate, setNameDate] = useState(true);
  const box = useModal(true, onClose, returnFocus);
  const printable = practiceLines(lines).length > 0 || lines.length > 0;
  return (
    <div className="fi-scrim">
      <div ref={box} className="fi-dialog fi-print-dialog" role="dialog" aria-modal="true" aria-label="Print">
        <div className="fi-preview" role="group" aria-label="Pages to print" tabIndex={0}>
          <PrintPages title={title} lines={lines} answerKey={withKey} bank={bank} nameDate={nameDate} />
        </div>
        <div className="fi-print-side">
          <div className="fi-popover-head">
            <h2 className="fi-dialog-title">Print</h2>
            <button type="button" className="fi-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
          </div>
          <div className="fi-checks">
            <label className="fi-check"><input type="checkbox" checked={withKey} onChange={(event) => setKey(event.target.checked)} />Answer key on the last page</label>
            <label className="fi-check"><input type="checkbox" checked={bank} onChange={(event) => setBank(event.target.checked)} />Word bank</label>
            <label className="fi-check"><input type="checkbox" checked={nameDate} onChange={(event) => setNameDate(event.target.checked)} />Name and date lines</label>
          </div>
          <div className="fi-spacer" />
          <button type="button" className="fi-button fi-button-primary fi-wide" aria-disabled={printable ? undefined : 'true'} onClick={() => { if (printable) window.print(); }}>
            <Icon name="print" />Print
          </button>
        </div>
      </div>
    </div>
  );
}

export const blankCount = (lines: Line[]): number => lines.reduce((sum, line) => sum + blanksOf(line).length, 0);

import { describe, expect, it } from 'vitest';
import { pickWorksheetAnswer, worksheetAnswerList } from '../../src/math/worksheet-answers';

describe('worksheet answers', () => {
  const sheet = {
    problems: [{ setup: 's1', answer: 'a1' }, { setup: 's2', answer: 'a2' }],
    bonus: { setup: 'sb', answer: 'ab' },
  };

  it('lists the problems in order, then the bonus', () => {
    expect(worksheetAnswerList(sheet)).toEqual([
      { setup: 's1', answer: 'a1' }, { setup: 's2', answer: 'a2' }, { setup: 'sb', answer: 'ab' },
    ]);
  });

  it('picks one item from a fetched list', () => {
    expect(pickWorksheetAnswer(worksheetAnswerList(sheet), 2)).toEqual({ setup: 'sb', answer: 'ab' });
  });

  it('treats an empty list (a drafts-closed build) or malformed data as missing', () => {
    expect(pickWorksheetAnswer([], 0)).toBeUndefined();
    expect(pickWorksheetAnswer({}, 0)).toBeUndefined();
    expect(pickWorksheetAnswer([{ setup: 1, answer: 'x' }], 0)).toBeUndefined();
    expect(pickWorksheetAnswer([null], 0)).toBeUndefined();
  });
});

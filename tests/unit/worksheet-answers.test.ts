import { describe, expect, it } from 'vitest';
import { readWorksheetAnswer, worksheetAnswerList, worksheetAnswerUrl } from '../../src/math/worksheet-answers';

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

  it('serves each item from its own file, numbered from 1', () => {
    expect(worksheetAnswerUrl(0)).toBe('/learn/math/worksheet-answers/1.json');
    expect(worksheetAnswerUrl(2)).toBe('/learn/math/worksheet-answers/3.json');
  });

  it('reads one fetched item and treats malformed data as missing', () => {
    expect(readWorksheetAnswer({ setup: 'sb', answer: 'ab' })).toEqual({ setup: 'sb', answer: 'ab' });
    expect(readWorksheetAnswer([{ setup: 's1', answer: 'a1' }])).toBeUndefined();
    expect(readWorksheetAnswer({ setup: 1, answer: 'x' })).toBeUndefined();
    expect(readWorksheetAnswer(null)).toBeUndefined();
  });
});

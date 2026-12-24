/**
 * Tool, study set, file text, study set, tool: 1,000 seeded documents for flashcards, practice quiz, fill-in, organizer
 * and sample questions. study-set-roundtrip-samples.test.ts does the notebook, math and cases.
 */
import { describe, expect, it } from 'vitest';
import type { SampleItem } from '../../src/islands/questions';
import { parseItems } from '../../src/islands/fillin';
import { addAlt, flatText, markRange, parseLine, type Line } from '../../src/islands/fillin/model';
import { addCard, deleteCard, moveCardTo, newDeck, setTitle, swapSides, updateCard, type Deck } from '../../src/islands/flashcards/deck';
import { parseSet } from '../../src/islands/organizer';
import type { Choice } from '../../src/islands/practicequiz/quiz';
import { fillInFileToSet, linesToSet, setToFillInFile, setToLines, type FillInFile } from '../../src/study-set/adapters/fill-in';
import { cardFileToSet, deckToSet, setToCardFile, setToDeck, type CardFile } from '../../src/study-set/adapters/flashcards';
import { organizerFileToSet, setToOrganizer, setToOrganizerFile, type OrganizerFile } from '../../src/study-set/adapters/organizer';
import { quizToSet, setToQuiz, type QuizQuestion } from '../../src/study-set/adapters/practice-quiz';
import { questionFileToSet, setToQuestionFile, setToSampleQuestions, type QuestionFile } from '../../src/study-set/adapters/questions';
import { CHOICE_IDS, LIMITS, type Asset } from '../../src/study-set/types';
import { clean, cleanAll, eachSeed, expectReached, now, PLAIN, throughFile, TIME, WORDS, type Maker } from './study-set-roundtrip';

/** A tool's title: often none, and sometimes the very words a set without a title gets. */
const title = (make: Maker, untitled: string): string => (make.chance(0.2) ? make.pick(['', '  ', '\u2000', untitled]) : make.text(LIMITS.set.title));
/** The words after `title` in a file: only a title with something written is cleaned. */
const titleAfter = (text: string): string => (text.trim() === '' ? text : clean(text));
/** A file's own id: the set's id is `prefix` and this, so together they are at most as long as a set id may be. */
const fileId = (make: Maker, prefix: string): string => make.id(make.int(0, 99), LIMITS.set.id.max - prefix.length);
const lesson = (make: Maker): string => make.pick(['u00-t01-l01', 'M05-L02', 'study-skills-01']);

function cardFile(make: Maker): CardFile {
  return {
    // A file in a folder has a "/" in its id.
    id: `${make.chance(0.2) ? 'u00/' : ''}${make.id(make.int(0, 99), LIMITS.set.id.max - 'set-cards-u00/'.length)}`, lesson: lesson(make), title: make.text(LIMITS.set.title),
    status: make.pick(['placeholder', 'sample', 'draft', 'in_review', 'published']),
    cards: make.many(1, 6, (index) => {
      const back = make.text({ min: 1, max: 600 });
      const letters = [...back];
      const start = make.int(0, letters.length - 1);
      const blank = letters.slice(start, start + make.int(1, 12)).join('').trim();
      return { id: make.id(index), front: make.text({ min: 1, max: 300 }), back, ...(blank !== '' && make.chance(0.5) ? { blank } : {}) };
    }),
  };
}

describe('flashcards', () => {
  /** A deck made with the builder's own actions, sometimes starting from a lesson's cards. */
  function deck(make: Maker): Deck {
    let made = make.chance(0.2) ? setToDeck(cardFileToSet(cardFile(make), now)).deck : newDeck(make.int(0, 4));
    for (const { id } of made.cards) if (make.chance(0.8)) made = updateCard(made, id, { front: make.text(LIMITS.term.front), back: make.text(LIMITS.term.back) });
    for (let n = make.int(0, 6); n > 0; n -= 1) made = make.chance(0.2) ? addCard(made).deck : addCard(made, make.text(LIMITS.term.front), make.text(LIMITS.term.back)).deck;
    for (let n = make.int(0, 3); n > 0 && made.cards.length > 0; n -= 1) {
      const { id } = make.pick(made.cards);
      const change = make.int(1, 5);
      if (change === 1) made = deleteCard(made, id);
      if (change === 2) made = moveCardTo(made, id, make.int(0, 5));
      if (change === 3) made = updateCard(made, id, { front: make.pick(['', ' ', '\n']) });
      if (change === 4) made = updateCard(made, id, { back: '' });
      if (change === 5 && made.cards.every(({ back }) => back.length <= LIMITS.term.front.max)) made = swapSides(made);
    }
    return setTitle(made, title(make, 'New set'));
  }

  it('a deck comes back with its title, cards, ids and next number', () => {
    const decks: Deck[] = [];
    eachSeed((make) => {
      const before = deck(make);
      decks.push(before);
      const written = before.cards.filter(({ front, back }) => front.trim() !== '' || back.trim() !== '');
      const half = written.flatMap(({ front, back }, index) => [
        ...(front.trim() === '' ? [`too-short items[${index}].front`] : []), ...(back.trim() === '' ? [`too-short items[${index}].back`] : []),
      ]);
      const after = setToDeck(throughFile(deckToSet(before, { id: make.setId(), now }), half));
      // Cards with nothing on them are left out, and the editor never shows an empty list.
      const cards = written.length > 0 ? written.map(({ id, front, back }) => ({ id, front: clean(front), back: clean(back) })) : [{ id: `card-${before.nextId}`, front: '', back: '' }];
      expect(after).toStrictEqual({ deck: { title: titleAfter(before.title), cards, nextId: before.nextId + (written.length > 0 ? 0 : 1) }, skipped: [], withExtras: [] });
    });
    const cards = decks.flatMap((made) => made.cards).filter(({ front, back }) => front.trim() !== '' && back.trim() !== '');
    expectReached(cards.map(({ front }) => front), LIMITS.term.front);
    expectReached(cards.map(({ back }) => back), LIMITS.term.back);
    expectReached(decks.map((made) => made.title).filter((text) => text.trim() !== ''), LIMITS.set.title);
    expect(decks.some((made) => made.cards.length === 0)).toBe(true);
  }, TIME);

  it('a lesson card file comes back whole', () => {
    let keptRaw = 0;
    eachSeed((make) => {
      const file = cardFile(make);
      const cards = file.cards.map((card) => {
        // Cleaning can join the end of the blank to an accent after it. json.ts then leaves both as they were written.
        if (card.blank !== undefined && !clean(card.back).includes(clean(card.blank))) {
          keptRaw += 1;
          return { ...card, front: clean(card.front) };
        }
        return cleanAll(card);
      });
      expect(setToCardFile(throughFile(cardFileToSet(file, now)))).toStrictEqual({ file: { ...file, title: clean(file.title), cards }, skipped: [] });
    });
    expect(keptRaw).toBeGreaterThan(0);
  }, TIME);
});

describe('practice quiz', () => {
  const picture = (id: string, path: string, alt: string, credit = ''): Asset => ({ id, kind: 'image', path, alt, width: 800, height: 600, credit });
  /** Pictures from several sets: one id for two pictures, two spellings of one description, and an id that looks numbered. */
  const pictures = [
    picture('img1', '/learn/house.svg', 'A house'), picture('img1', '/learn/cafe\u0301.svg', 'cafe\u0301'), picture('img1', '/learn/cafe\u0301.svg', 'caf\u00e9'),
    picture('img1-2', '/learn/tree.svg', '<b>"tree"</b>', 'שלום'), picture('img2', '/learn/tree.svg', ''),
  ];
  const upload = 'data:image/png;base64,AAAA';

  function question(make: Maker, index: number): QuizQuestion {
    const id = make.id(index);
    const answers = make.int(1, 3);
    const texts = make.many(2, 8, () => (make.chance(0.1) ? make.pick(['', ' ', '\n']) : make.text(LIMITS.mcq.choiceText)));
    const choices: Choice[] = texts.map((text, at) => ({ id: `c${index}-${at}`, text, correct: at < answers }));
    const asset = make.chance(0.4) ? make.pick(pictures) : undefined;
    return {
      id, text: make.text(LIMITS.mcq.stem), explanation: make.chance(0.3) ? '' : make.text(LIMITS.mcq.rationale), choices: make.shuffle(choices),
      ...(asset ? { image: asset.path, imageWidth: asset.width, imageHeight: asset.height, asset }
        : make.chance(0.1) ? { image: upload, imageWidth: 20, imageHeight: 10 } : { image: '' }),
      ...(make.chance(0.3) ? { answerType: 'multiple' as const } : {}),
    };
  }

  it('a quiz comes back with its title, questions, ticks, types, explanations and pictures', () => {
    const all: QuizQuestion[] = [];
    let unfinished = 0;
    eachSeed((make) => {
      const blank: QuizQuestion = { id: 'blank', text: ' ', explanation: '', image: '', choices: [{ id: 'c1', text: '', correct: true }, { id: 'c2', text: '\n', correct: false }] };
      const written = make.many(0, 5, (index) => question(make, index));
      const quiz = { title: title(make, 'New quiz'), questions: make.chance(0.2) ? [...written, blank] : written };
      all.push(...written);
      const filled = written.map((entry) => entry.choices.filter(({ text }) => text.trim() !== ''));
      // The quiz lets an author stop half way. The set keeps that question, and the validator says what is missing.
      const problems = filled.flatMap((choices, index) => [
        ...(choices.length < 2 ? [`too-few items[${index}].choices`] : []), ...(choices.some(({ correct }) => correct) ? [] : [`answer-count items[${index}].answer`]),
      ]);
      unfinished += problems.length;
      const { set, picturesLeftOut } = quizToSet(quiz, { id: make.setId(), now });
      expect(picturesLeftOut).toEqual(written.filter(({ image }) => image === upload).map(({ id }) => id));
      const view = setToQuiz(throughFile(set, problems));
      // A picture's own id can get a number, so ids are checked on their own below.
      const withoutAssetId = view.quiz.questions.map((entry) => (entry.asset ? { ...entry, asset: { ...entry.asset, id: '' } } : entry));
      const expected = written.map((entry, index) => {
        const ticks = filled[index]!.filter(({ correct }) => correct).length;
        return {
          id: entry.id, text: clean(entry.text), explanation: clean(entry.explanation), image: entry.asset?.path ?? '',
          ...(entry.asset ? { imageWidth: 800, imageHeight: 600, asset: { ...entry.asset, id: '', alt: clean(entry.asset.alt) } } : {}),
          choices: filled[index]!.map(({ text, correct }, at) => ({ id: `${entry.id}-${CHOICE_IDS[at]}`, text: clean(text), correct })),
          // Two ticks already say select-all, so the note is only kept when they do not.
          ...(entry.answerType === 'multiple' && ticks < 2 ? { answerType: 'multiple' } : {}),
        };
      });
      expect({ ...view, quiz: { ...view.quiz, questions: withoutAssetId } })
        .toStrictEqual({ quiz: { title: titleAfter(quiz.title), questions: expected }, skipped: [], choiceNotes: [] });
      // Two questions share a picture record after the trip exactly when they did before.
      const used = new Map<string, Asset>();
      written.forEach(({ asset }, index) => {
        if (!asset) return;
        const { id } = view.quiz.questions[index]!.asset!;
        expect(used.get(id) ?? asset).toBe(asset);
        used.set(id, asset);
      });
      expect(new Set(used.values()).size).toBe(used.size);
    });
    expect(unfinished).toBeGreaterThan(0);
    expectReached(all.map(({ text }) => text), LIMITS.mcq.stem);
    expectReached(all.map(({ explanation }) => explanation), LIMITS.mcq.rationale);
    expectReached(all.map(({ choices }) => choices), LIMITS.mcq.choices);
    expectReached(all.flatMap(({ choices }) => choices.map(({ text }) => text)).filter((text) => text.trim() !== ''), LIMITS.mcq.choiceText);
  }, TIME);
});

describe('fill-in', () => {
  /**
   * A line, and whether it can be a cloze item. The others are kept in `ext`, word for word. A set reads `[[a]b]]` as
   * plain text and the builder reads it as a blank, so `changed` names a cloze line that also has one of those ("mixed").
   */
  type Made = { line: Line; as: 'cloze' | 'mixed' | 'other' | 'empty' };
  const answer = (make: Maker): string => make.pick([...PLAIN.filter((word) => word.trim() !== ''), 'a[b', 'two words']);
  const blank = (make: Maker): string => `[[${[answer(make), ...make.many(0, 3, () => answer(make))].join('|')}]]`;

  function line(make: Maker, index: number): Made {
    const id = `fi-${index}`;
    const words = () => make.text({ min: 1, max: 60 }, [...PLAIN, '|', 'a|b', 'two\r\nlines', 'tab\there']);
    const cloze = (raw: string): Made => ({ line: parseLine(raw, id), as: 'cloze' });
    const other = (made: Line): Made => ({ line: made, as: 'other' });
    switch (make.int(1, 16)) {
      case 1: return { line: make.chance(0.5) ? { id, segs: [] } : parseLine(' \t ', id), as: 'empty' };
      case 2: return other(parseLine(words(), id));
      case 3: return other(parseLine(`${words()} [[ ]] and ${blank(make)}`, id));
      case 4: return other(parseLine(`${words()} [[a]b]]`, id));
      case 5: return other(addAlt(parseLine('Press [[enter]].', id), 1, 'enter]'));
      case 6: {
        const plain = parseLine('press [pear] now', id);
        return other(markRange(plain, flatText(plain).indexOf('pear'), flatText(plain).indexOf('pear') + 4));
      }
      case 7: return cloze('[[x]]');
      case 8: return cloze(`[[${answer(make)}]] `.padEnd(LIMITS.cloze.text.max, 'long'));
      case 9: return cloze(`${blank(make)} and [[ left open ${words()}`);
      case 10: return cloze(`${words()} ]] stray ${blank(make)}]`);
      case 11: return { ...cloze(`${blank(make)}${blank(make)} [[a]b]]`), as: 'mixed' };
      default: return cloze(make.many(1, 3, () => `${words()} ${blank(make)}`).join(' ') + words());
    }
  }

  it('the builder\'s lines come back in order, with every blank and other answer', () => {
    let merged = 0;
    const sizes: string[] = [];
    eachSeed((make) => {
      // 300 lines are the most the builder holds.
      const full = make.chance(0.005);
      const made = make.many(full ? 300 : 0, full ? 300 : 8, (index) => line(make, index + 1));
      const before = { title: title(make, 'New fill-in'), lines: made.map((entry) => entry.line) };
      const set = linesToSet(before, { id: make.setId(), now });
      expect(set.items.map(({ id }) => id)).toEqual(made.filter(({ as }) => as === 'cloze' || as === 'mixed').map((entry) => entry.line.id));
      set.items.forEach((item) => sizes.push(item.kind === 'cloze' ? String(item.text) : ''));
      const long = set.items.flatMap((item, index) => (String((item as { text: string }).text).length > LIMITS.cloze.text.max ? [`too-long items[${index}].text`] : []));
      const changed: string[] = [];
      const lines = made.filter(({ as }) => as !== 'empty').map(({ line: { id, segs }, as }) => {
        if (as === 'other') return { id, segs };
        if (as === 'mixed') changed.push(id);
        const whole = segs.map((seg) => (seg.kind === 'text' ? seg.text : `[[${[seg.word, ...seg.alts].join('|')}]]`)).join('');
        // One text, one rule: json.ts cleans the whole line or, when that would make it longer, none of it.
        if (whole.normalize('NFC').length > whole.length) return { id, segs };
        const after = segs.map((seg) => {
          if (seg.kind === 'text') return { kind: 'text' as const, text: seg.text.normalize('NFC') };
          // Two spellings of one letter become one, so an answer can turn into a repeat. The builder drops it and `changed` names the line.
          const [word, ...alts] = [...new Set([seg.word, ...seg.alts].map((entry) => entry.normalize('NFC')))];
          if (alts.length < seg.alts.length && !changed.includes(id)) changed.push(id);
          return { kind: 'blank' as const, word: word!, alts };
        });
        return { id, segs: after };
      });
      merged += changed.length;
      expect(setToLines(throughFile(set, long))).toStrictEqual({ title: titleAfter(before.title), lines, skipped: [], withDistractors: [], changed });
    });
    expect(merged).toBeGreaterThan(0);
    expect(Math.max(...sizes.map(({ length }) => length))).toBeGreaterThanOrEqual(LIMITS.cloze.text.max);
    expect(sizes).toContain('[[x]]');
  }, TIME);

  it('a lesson fill-in file comes back whole, and names what a set reads differently', () => {
    const wrong: string[][] = [];
    eachSeed((make) => {
      const words = () => make.text({ min: 1, max: 60 }, WORDS.filter((word) => !word.includes('[[') && !word.includes(']]')));
      const misread = new Set<string>();
      const items = make.many(0, 8, (index) => {
        const id = make.id(index);
        const odd = make.chance(0.1);
        if (odd) misread.add(id);
        const start = `${words()} [[${odd ? make.pick(['a|b', 'a]b', '|', 'pear|']) : make.pick([' pear ', '[pear', 'two\r\nlines', answer(make)])}]]`;
        const sentence = make.chance(0.1) ? start.padEnd(400, 'long') : make.chance(0.1) ? '[[x]]' : `${start}${words()}`;
        if (sentence === '[[x]]') misread.delete(id);
        const distractors = make.chance(0.05) ? [] : make.many(0, make.chance(0.05) ? 10 : LIMITS.cloze.distractors.max, () => make.text(LIMITS.cloze.distractor));
        const listed = make.chance(0.7);
        // The lesson file has no limit on wrong choices and a set has one, so an item with more is left out by name.
        if (listed && distractors.length > LIMITS.cloze.distractors.max) misread.add(id);
        wrong.push(distractors);
        return { id, sentence, ...(listed ? { distractors } : {}) };
      });
      const file: FillInFile = { id: fileId(make, 'set-fill-in-'), lesson: lesson(make), status: 'sample', items };
      parseItems(items);
      const { set, leftOut } = fillInFileToSet(file, now);
      expect(leftOut).toEqual([...misread]);
      const kept = items.filter(({ id }) => !misread.has(id));
      const after = setToFillInFile(throughFile(set));
      if (kept.length === 0) return expect(after).toBeNull();
      // The board treats an empty list of wrong choices as no list, and the file is written without it.
      const expected = kept.map(({ distractors = [], ...item }) => cleanAll({ ...item, ...(distractors.length > 0 ? { distractors } : {}) }));
      expect(after).toStrictEqual({ file: { ...file, items: expected }, skipped: [] });
    });
    expect(wrong.some(({ length }) => length > LIMITS.cloze.distractors.max)).toBe(true);
    expectReached(wrong.filter(({ length }) => length <= LIMITS.cloze.distractors.max), LIMITS.cloze.distractors);
    expectReached(wrong.flat(), LIMITS.cloze.distractor);
  }, TIME);
});

describe('organizer', () => {
  it('a sort lesson comes back whole and opens on the board', () => {
    const files: OrganizerFile[] = [];
    eachSeed((make) => {
      const groups = make.many(LIMITS.sort.groups.min, LIMITS.sort.groups.max, (index) => ({ id: make.id(index, 100), name: make.text({ min: 1, max: 200 }) }));
      const file: OrganizerFile = {
        // The file allows a longer title than a set does.
        id: fileId(make, 'set-sort-'), lesson: lesson(make), status: 'sample', title: make.text({ min: 1, max: make.chance(0.1) ? 200 : LIMITS.set.title.max }), groups,
        items: make.many(LIMITS.sort.entries.min, LIMITS.sort.entries.max, (index) => ({ id: make.id(index, 100), text: make.text({ min: 1, max: 1000 }), group: make.pick(groups).id })),
      };
      files.push(file);
      const long = file.title.length > LIMITS.set.title.max ? ['too-long title'] : [];
      const set = throughFile(organizerFileToSet(file, now), long);
      const expected = cleanAll(file);
      expect(setToOrganizerFile(set)).toStrictEqual({ file: expected, skipped: [] });
      expect(setToOrganizer(set)).toStrictEqual({ sorts: [parseSet(expected)], skipped: [] });
    });
    expectReached(files.map(({ groups }) => groups), LIMITS.sort.groups);
    expectReached(files.map(({ items }) => items), LIMITS.sort.entries);
    expect(files.some((file) => file.title.length > LIMITS.set.title.max)).toBe(true);
  }, TIME);
});

describe('sample questions', () => {
  function question(make: Maker, index: number, stem: number, rationale: number): SampleItem {
    const choices = make.shuffle((['a', 'b', 'c', 'd', 'e'] as const).slice(0, make.int(2, 5))).map((id) => ({ id, text: make.text(LIMITS.mcq.choiceText) }));
    const type = make.pick(['single', 'sata'] as const);
    return {
      id: make.id(index), status: 'sample', type, stem: make.text({ min: 1, max: stem }), choices,
      key: make.shuffle(choices).slice(0, type === 'single' ? 1 : make.int(1, choices.length)).map(({ id }) => id),
      rationales: Object.fromEntries(choices.map(({ id }) => [id, make.text({ min: 1, max: rationale })])),
    };
  }
  const file = (make: Maker, items: SampleItem[]): QuestionFile => ({ id: fileId(make, 'set-questions-'), lesson: lesson(make), status: 'sample', items });

  it('a questions file comes back whole, with select-all, keys and every explanation', () => {
    eachSeed((make) => {
      const before = file(make, make.many(0, make.chance(0.02) ? 30 : 5, (index) => question(make, index, 400, 400)));
      const after = setToQuestionFile(throughFile(questionFileToSet(before, now)));
      // A file needs at least one question.
      if (before.items.length === 0) return expect(after).toBeNull();
      expect(after).toStrictEqual({ file: cleanAll(before), skipped: [], overallNotes: [] });
    });
  }, TIME);

  it('the player gets every question back up to a set\'s own limits, and the file names those too long for it', () => {
    const all: SampleItem[] = [];
    eachSeed((make) => {
      const before = file(make, make.many(1, 5, (index) => question(make, index, LIMITS.mcq.stem.max, LIMITS.mcq.choiceRationale.max)));
      all.push(...before.items);
      const set = throughFile(questionFileToSet(before, now));
      const items = cleanAll(before.items);
      expect(setToSampleQuestions(set)).toStrictEqual({ items, skipped: [], overallNotes: [] });
      const fits = items.filter(({ stem, rationales }) => stem.length <= 400 && Object.values(rationales).every((text) => text.length <= 400));
      const skipped = items.filter((item) => !fits.includes(item)).map(({ id }) => id);
      expect(setToQuestionFile(set)).toStrictEqual(fits.length === 0 ? null : { file: { ...before, items: fits }, skipped, overallNotes: [] });
    });
    expectReached(all.map(({ stem }) => stem), LIMITS.mcq.stem);
    expectReached(all.flatMap(({ choices }) => choices.map(({ text }) => text)), LIMITS.mcq.choiceText);
    expect(Math.max(...all.flatMap(({ rationales }) => Object.values(rationales).map(({ length }) => length)))).toBe(LIMITS.mcq.choiceRationale.max);
  }, TIME);
});

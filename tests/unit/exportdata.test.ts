import { describe, expect, it } from 'vitest';
import { parseRows } from '../../scripts/check-batch/csv';
import { exportCsv, exportCsvBlobs, exportJson, exportJsonBlob, StudyEventPages, type ExportData } from '../../src/islands/exportdata';
import { emptyProgress, readProgress, saveProgress, withOnboarding, withPile, withStars } from '../../src/scripts/progress';
import { loadStats, STATS_STORAGE_KEY } from '../../src/islands/gameresults';
import { serialize } from '../../src/islands/gamestats';

const exportDate = '2026-11-01T08:00:00.000Z';
const sample = {
  profile: { displayName: 'Sample Student', email: 'sample@example.invalid', createdAt: '2026-10-01T12:00:00.000Z' },
  onboarding: { course: 'fundamentals', examDate: '2026-12-01', done: true, school: 'Sample School' },
  progress: [{ id: 'sample-item', result: true, date: '2026-10-31' }],
  reviewState: [{ id: 'sample-card', nextDueDate: '2026-11-03', interval: 3 }],
  gameStats: [{ game: 'pulse', day: '2026-10-31', solved: false, tries: 7 }],
  sudokuStats: [{ level: 'medium', day: '2026-10-31', seconds: 412 }],
} satisfies ExportData;
const json = (data: unknown) => JSON.parse(exportJson(data, exportDate));
const file = (data: unknown, name: string) => exportCsv(data).find(entry => entry.fileName === `${name}.csv`)!.text;

function sampleStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}
function sampleGuest() {
  const setup = withOnboarding(emptyProgress(), { course: 'fundamentals', examDate: '2026-12-01' });
  const known = withPile(setup, 'sample-deck', 'sample-card-a', 'know');
  const learning = withPile(known, 'sample-deck', 'sample-card-b', 'learning');
  return withStars(learning, 'sample-deck', ['sample-card-a', 'sample-card-c']);
}

describe('adaptive study history section', () => {
  const event = {
    course: 'fundamentals', module: 'module-1', lesson: 'lesson-1', concept: 'concept-1', level: 'apply', item: 'item-1',
    activity: 'quiz', correct: true, day: '2026-11-28', at: 1_795_200_000_000, technique: 'matching', options: 4,
  };
  const bare: Record<string, unknown> = { ...event, item: 'item-2', correct: false };
  delete bare.activity;
  delete bare.technique;
  delete bare.options;
  it('is written to JSON and to adaptive.csv, one row per event in field order', () => {
    const adaptive = { version: 1, events: [event, bare] };
    expect(json({ adaptive }).adaptive).toEqual(adaptive);
    expect(json({ adaptive }).dropped).toEqual([]);
    expect(parseRows(file({ adaptive }, 'adaptive'))).toEqual([
      ['course', 'module', 'lesson', 'concept', 'level', 'item', 'activity', 'correct', 'day', 'at', 'technique', 'options'],
      ['fundamentals', 'module-1', 'lesson-1', 'concept-1', 'apply', 'item-1', 'quiz', 'true', '2026-11-28', '1795200000000', 'matching', '4'],
      ['fundamentals', 'module-1', 'lesson-1', 'concept-1', 'apply', 'item-2', '', 'false', '2026-11-28', '1795200000000', '', ''],
    ]);
  });
  it('carries unit pre-test counts into JSON and adaptivePretests.csv, and drops impossible rows', () => {
    const pretests = [{ lesson: 'm01-l01', asked: 2, right: 2, day: '2026-12-03' }, { lesson: 'm01-l02', asked: 2, right: 3, day: '2026-12-03' }];
    const out = json({ adaptive: { version: 1, events: [], pretests } });
    expect(out.adaptive.pretests).toEqual([pretests[0]]);
    expect(parseRows(file({ adaptive: { version: 1, events: [], pretests: [pretests[0]] } }, 'adaptivePretests'))).toEqual([
      ['lesson', 'asked', 'right', 'day'], ['m01-l01', '2', '2', '2026-12-03'],
    ]);
    expect(exportCsv({ adaptive: { version: 1, events: [] } }).some(entry => entry.fileName === 'adaptivePretests.csv')).toBe(false);
  });
  it('is left out of JSON and the file list when not supplied', () => {
    expect('adaptive' in json({})).toBe(false);
    expect(exportCsv({}).some(entry => entry.fileName === 'adaptive.csv')).toBe(false);
  });
  it('drops unknown fields by name, never by value', () => {
    const out = json({ adaptive: { version: 1, extra: 'x', events: [{ ...event, answerText: 'secret', userId: 'u' }, { ...event, level: 'bogus' }] } });
    expect(out.adaptive.events).toHaveLength(1);
    expect(out.adaptive.events[0]).toEqual(event);
    expect(out.dropped).toEqual(expect.arrayContaining(['adaptive.extra', 'adaptive.events[0].answerText', 'adaptive.events[0].userId', 'adaptive.events[1].level', 'adaptive.events[1]']));
    expect(JSON.stringify(out.dropped)).not.toContain('secret');
  });
});

describe('JSON export', () => {
  it('round-trips a validated study resume snapshot in JSON and CSV', () => {
    const resume = {
      version: 1, tool: 'fill-in', page: '/learn/sample', module: 'module-1', step: 'step-2', itemIndex: 1,
      itemId: 'item-2', totalItems: 3, answers: { 'item-2': 'student answer' }, timer: null, phase: 'working', savedAt: 1_795_200_000_000,
    };
    expect(json({ resume }).resume).toEqual(resume);
    expect(parseRows(file({ resume }, 'resume'))).toEqual([
      ['version', 'tool', 'page', 'module', 'step', 'itemIndex', 'itemId', 'totalItems', 'answers', 'timer', 'phase', 'savedAt'],
      ['1', 'fill-in', '/learn/sample', 'module-1', 'step-2', '1', 'item-2', '3', '{"item-2":"student answer"}', '', 'working', '1795200000000'],
    ]);
  });

  it('preserves all 500 validated resume answers in JSON and CSV', () => {
    const answers = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`item-${index}`, 'answer']));
    const resume = {
      version: 1, tool: 'fill-in', page: '/learn/sample', itemIndex: 0, totalItems: 500,
      answers, timer: null, phase: 'working', savedAt: 1_795_200_000_000,
    };
    expect(Object.keys(json({ resume }).resume.answers)).toHaveLength(500);
    expect(json({ resume }).resume.answers['item-499']).toBe('answer');
    const rows = parseRows(file({ resume }, 'resume'));
    expect(rows).toHaveLength(2);
    expect(JSON.parse(rows[1][8]!)).toEqual(answers);
  });

  it('round-trips every allowed sample section with a caller-supplied date and format', () => {
    expect(json(sample)).toEqual({ format: 'cueory-export-1', exportDate, ...sample, signInDetails: [], account: {}, attempts: [], examPlans: [], reviewRows: [], adaptiveBlocks: [], adaptiveObjectives: [], adaptiveDays: [], reports: [], sessions: [], notebooks: [], notebookPages: [], notebookClips: [], studyEvents: [], dropped: [] });
    expect(exportJson(sample, exportDate)).toContain('\n  "profile": {\n    "displayName": "Sample Student",');
  });

  it('retains the existing scalar sign-in metadata JSON/CSV contract without exporting nested objects', () => {
    const signInDetails = [
      { name: 'avatar_url', value: 'https://example.invalid/sample.png' },
      { name: 'email_verified', value: true },
      { name: 'nested', value: { private: 'not a scalar' } },
    ];
    const result = json({ signInDetails });
    expect(result.signInDetails).toEqual(signInDetails.slice(0, 2));
    expect(result.dropped).toEqual(['signInDetails[2]', 'signInDetails[2].value']);
    expect(parseRows(file({ signInDetails }, 'signInDetails'))).toEqual([
      ['name', 'value'],
      ['avatar_url', 'https://example.invalid/sample.png'],
      ['email_verified', 'true'],
    ]);
  });

  it('includes the account email as personal data in JSON and CSV', () => {
    expect(json(sample).profile.email).toBe('sample@example.invalid');
    expect(parseRows(file(sample, 'profile'))).toEqual([
      ['displayName', 'email', 'createdAt', 'nameChangeWindowStart', 'nameChangesInWindow'],
      ['Sample Student', 'sample@example.invalid', '2026-10-01T12:00:00.000Z', '', ''],
    ]);
    expect(json({ profile: { email: null } }).profile).toEqual({ email: null });
  });

  it('preserves display-name change history in personal exports and validates its limits', () => {
    const profile = {
      displayName: 'Sample Student',
      nameChangeWindowStart: '2026-11-01T08:00:00+00:00',
      nameChangesInWindow: 3,
    };
    expect(json({ profile }).profile).toEqual({
      ...profile, nameChangeWindowStart: '2026-11-01T08:00:00.000Z',
    });
    expect(parseRows(file({ profile }, 'profile'))).toEqual([
      ['displayName', 'email', 'createdAt', 'nameChangeWindowStart', 'nameChangesInWindow'],
      ['Sample Student', '', '', '2026-11-01T08:00:00.000Z', '3'],
    ]);
    expect(json({ profile: { nameChangeWindowStart: 'later', nameChangesInWindow: 11 } }).dropped)
      .toEqual(['profile.nameChangeWindowStart', 'profile.nameChangesInWindow']);
  });

  it.each([
    ['2026-11-01T08:00:00+00:00', '2026-11-01T08:00:00.000Z'],
    ['2026-11-01T13:30:00+05:30', '2026-11-01T08:00:00.000Z'],
    ['2026-11-01T01:00:00-07:00', '2026-11-01T08:00:00.000Z'],
    ['2026-11-01T00:15:00+01:00', '2026-10-31T23:15:00.000Z'],
    ['2026-12-31T23:30:00-01:00', '2027-01-01T00:30:00.000Z'],
    ['2026-11-01T13:30:00.123456+05:30', '2026-11-01T08:00:00.123456Z'],
    ['2026-11-01T08:00:00.000001Z', '2026-11-01T08:00:00.000001Z'],
    ['2026-11-01T08:00:00.123450+00:00', '2026-11-01T08:00:00.12345Z'],
  ])('normalizes Postgres timestamp %s to UTC without losing microseconds', (date, expected) => {
    const input = { profile: { createdAt: date }, progress: [{ id: 'sample-item', result: true, date }] };
    expect(json(input).profile.createdAt).toBe(expected);
    expect(json(input).progress[0].date).toBe(expected);
    expect(parseRows(file(input, 'profile'))[1][2]).toBe(expected);
    expect(JSON.parse(exportJson({}, date)).exportDate).toBe(expected);
  });

  it.each(['2026-02-30T08:00:00+00:00', '2026-11-01T24:00:00Z', '2026-11-01T08:60:00Z', '2026-11-01T08:00:00+24:00', '2026-11-01T08:00:00.1234567Z'])('reports malformed timestamp %s by field, without its value', createdAt => {
    const result = json({ profile: { createdAt } });
    expect(result.profile).toEqual({});
    expect(result.dropped).toEqual(['profile.createdAt']);
    expect(JSON.stringify(result)).not.toContain(createdAt);
  });

  it('round-trips the actual persisted guest record, including every pile, star and setup answer', () => {
    const storage = sampleStorage();
    expect(saveProgress(storage, sampleGuest())).toBe(true);
    const stored = readProgress(storage);
    expect(json({ progress: stored }).progress).toEqual(stored);
    expect(json({ progress: stored }).dropped).toEqual([]);
    const rows = parseRows(file({ progress: stored }, 'progress'));
    expect(rows[0]).toEqual(['id', 'result', 'date', 'deckId', 'progressVersion', 'course', 'examDate', 'done']);
    expect(rows.slice(1).map(row => row.slice(0, 4))).toEqual([
      ['sample-card-a', 'know', '', 'sample-deck'], ['sample-card-b', 'learning', '', 'sample-deck'],
      ['sample-card-a', 'starred', '', 'sample-deck'], ['sample-card-c', 'starred', '', 'sample-deck'],
    ]);
    expect(rows.slice(1).every(row => JSON.stringify(row.slice(4)) === JSON.stringify(['1', 'fundamentals', '2026-12-01', 'true']))).toBe(true);
  });

  it('retains empty/absent-answer guest state and empty decks without fabricating card dates', () => {
    const empty = emptyProgress();
    expect(json({ progress: empty }).progress).toEqual(empty);
    expect(parseRows(file({ progress: empty }, 'progress'))[1]).toEqual(['', '', '', '', '1', '', '', 'false']);
    const withEmptyDeck = { ...empty, decks: { 'sample-empty': { know: [], learning: [], starred: [] } } };
    expect(json({ progress: withEmptyDeck }).progress).toEqual(withEmptyDeck);
    expect(parseRows(file({ progress: withEmptyDeck }, 'progress'))[1][3]).toBe('sample-empty');
  });

  it('orders guest deck fields consistently and exports cards for decks no longer shown', () => {
    const a = { know: ['sample-a'], learning: [], starred: [] };
    const b = { know: [], learning: ['sample-b'], starred: [] };
    const guest = { ...sampleGuest(), decks: { 'sample-z': a, 'sample-removed': b } };
    const reordered = { decks: { 'sample-removed': b, 'sample-z': a }, onboarding: guest.onboarding, version: guest.version };
    expect(exportJson({ progress: guest }, exportDate)).toBe(exportJson({ progress: reordered }, exportDate));
    expect(json({ progress: guest }).progress.decks['sample-removed'].learning).toEqual(['sample-b']);
  });

  it('drops unknown guest fields and bad card entries by path while keeping the valid saved data', () => {
    const hidden = 'sample: discarded private value';
    const guest = sampleGuest();
    const input = { progress: {
      ...guest, private: hidden, onboarding: { ...guest.onboarding, private: hidden },
      decks: { 'sample-deck': { ...guest.decks['sample-deck'], private: hidden, know: ['sample-card-a', { private: hidden }] } },
    } };
    const result = json(input);
    expect(result.progress.decks['sample-deck'].know).toEqual(['sample-card-a']);
    expect(result.dropped).toEqual(['progress.decks.sample-deck.know[1]', 'progress.decks.sample-deck.private', 'progress.onboarding.private', 'progress.private']);
    expect(exportJson(input, exportDate)).not.toContain(hidden);
    expect(exportCsv(input).map(entry => entry.text).join('')).not.toContain(hidden);
    expect(json({ progress: { ...guest, version: 2 } }).dropped).toEqual(['progress', 'progress.version']);
  });

  it('does not mutate or share nested guest cards with the download', () => {
    const guest = sampleGuest();
    const before = structuredClone(guest);
    Object.values(guest.decks).forEach(deck => { Object.values(deck).forEach(Object.freeze); Object.freeze(deck); });
    Object.freeze(guest.decks); Object.freeze(guest.onboarding); Object.freeze(guest);
    const result = json({ progress: guest });
    result.progress.decks['sample-deck'].know.push('sample-change');
    exportCsv({ progress: guest });
    expect(guest).toEqual(before);
  });

  it('takes game history from the browser record without fetching it', () => {
    const storage = sampleStorage();
    storage.setItem(STATS_STORAGE_KEY, serialize(sample.gameStats));
    const gameStats = loadStats(storage, '2026-11-01').stats;
    expect(json({ gameStats }).gameStats).toEqual([{ ...sample.gameStats[0], game: 'vialo' }]);
  });

  it('uses fixed field order regardless of the input property order', () => {
    const reordered = {
      sudokuStats: [{ seconds: 412, day: '2026-10-31', level: 'medium' }],
      gameStats: [{ tries: 7, solved: false, day: '2026-10-31', game: 'pulse' }],
      reviewState: [{ interval: 3, nextDueDate: '2026-11-03', id: 'sample-card' }],
      progress: [{ date: '2026-10-31', result: true, id: 'sample-item' }],
      onboarding: { school: 'Sample School', done: true, examDate: '2026-12-01', course: 'fundamentals' },
      profile: { createdAt: '2026-10-01T12:00:00.000Z', email: 'sample@example.invalid', displayName: 'Sample Student' },
    };
    expect(exportJson(reordered, exportDate)).toBe(exportJson(sample, exportDate));
    expect(Object.keys(json(sample))).toEqual(['format', 'exportDate', 'profile', 'signInDetails', 'account', 'onboarding', 'progress', 'reviewState', 'gameStats', 'sudokuStats', 'attempts', 'examPlans', 'reviewRows', 'adaptiveBlocks', 'adaptiveObjectives', 'adaptiveDays', 'reports', 'sessions', 'notebooks', 'notebookPages', 'notebookClips', 'studyEvents', 'dropped']);
  });

  it('preserves attempt and history row order, false, zero, null and Unicode', () => {
    const input = {
      ...sample,
      profile: { displayName: 'Sample: 王 👩🏽‍⚕️', createdAt: null },
      onboarding: { course: null, examDate: null, done: false, school: null },
      progress: [sample.progress![0], { id: 'sample-other', result: 'learning', date: '2026-10-30' }],
      reviewState: [{ id: 'sample-card', nextDueDate: '2026-11-03', interval: 0 }],
      gameStats: [{ game: 'triage', day: '2026-10-31', solved: false, tries: 0 }],
    };
    const result = json(input);
    for (const section of Object.keys(input)) expect(result[section]).toEqual(input[section as keyof typeof input]);
  });

  it('makes empty sections explicit without inventing profile values or records', () => {
    expect(json({})).toEqual({
      format: 'cueory-export-1', exportDate, profile: {}, signInDetails: [], account: {}, onboarding: {}, progress: [], reviewState: [], gameStats: [], sudokuStats: [], attempts: [], examPlans: [], reviewRows: [], adaptiveBlocks: [], adaptiveObjectives: [], adaptiveDays: [], reports: [], sessions: [], notebooks: [], notebookPages: [], notebookClips: [], studyEvents: [], dropped: [],
    });
  });

  it('drops unknown fields at every depth and reports only sorted field paths', () => {
    const hidden = 'sample: discarded private value';
    const input = {
      ...sample, extra: { hidden },
      profile: { ...sample.profile, phoneNumber: hidden },
      onboarding: { ...sample.onboarding, tracking: hidden },
      progress: [{ ...sample.progress![0], rationale: hidden }],
      reviewState: [{ ...sample.reviewState![0], otherStudent: hidden }],
      gameStats: [{ ...sample.gameStats![0], fingerprint: hidden }],
    };
    expect(json(input)).toEqual({ ...json(sample), dropped: [
      'extra', 'gameStats[0].fingerprint', 'onboarding.tracking', 'profile.phoneNumber', 'progress[0].rationale', 'reviewState[0].otherStudent',
    ] });
    expect(exportJson(input, exportDate)).not.toContain(hidden);
    expect(exportCsv(input).map(entry => entry.text).join('')).not.toContain(hidden);
  });

  it('never executes getters or toJSON hooks, including unknown cyclic metadata', () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const profile = { displayName: 'Sample Student', toJSON: () => { throw new Error('must not execute'); } };
    Object.defineProperty(profile, 'private', { enumerable: true, get: () => { throw new Error('must not read'); } });
    const result = json({ profile, metadata: cycle });
    expect(result.profile).toEqual({ displayName: 'Sample Student' });
    expect(result.dropped).toEqual(['metadata', 'profile.private', 'profile.toJSON']);
    const withAccessor = Object.defineProperty({}, 'displayName', { enumerable: true, get: () => { throw new Error('must not read'); } });
    expect(json({ profile: withAccessor }).dropped).toEqual(['profile.displayName']);
  });

  it('copies only own properties from plain objects, including null-prototype data', () => {
    const profile = Object.assign(Object.create(null), { displayName: 'Sample Student' });
    expect(json({ profile }).profile).toEqual({ displayName: 'Sample Student' });
    expect(json({ profile: Object.create({ displayName: 'Sample Inherited' }) }).dropped).toEqual(['profile']);
    expect(json(JSON.parse('{"profile":{"__proto__":{"sample":"discarded"}}}')).dropped).toEqual(['profile.__proto__']);
  });

  it.each([null, [], 'sample: wrong shape', 1])('refuses a non-object sample input %j', input => {
    expect(json(input)).toEqual({ ...json({}), dropped: ['input'] });
  });

  it('drops wrong known-field types instead of copying arbitrary objects', () => {
    const result = json({
      profile: { displayName: { private: 'sample: hidden' }, createdAt: 'bad date' },
      onboarding: { course: [], examDate: '2026-02-30', done: 'true', school: 123 },
      progress: [{ id: 'sample-item', result: {}, date: '2026-10-31' }],
      reviewState: [{ id: 'sample-card', nextDueDate: '2026-11-01', interval: -1 }],
      gameStats: [{ game: 'sample: unknown', day: '2026-10-31', solved: false, tries: 1 }],
    });
    expect(result.profile).toEqual({});
    expect(result.onboarding).toEqual({});
    expect(result.progress).toEqual([]);
    expect(result.reviewState).toEqual([]);
    expect(result.gameStats).toEqual([]);
    expect(result.dropped).toEqual([
      'gameStats[0]', 'gameStats[0].game', 'onboarding.course', 'onboarding.done', 'onboarding.examDate', 'onboarding.school',
      'profile.createdAt', 'profile.displayName', 'progress[0]', 'progress[0].result', 'reviewState[0]', 'reviewState[0].interval',
    ]);
  });

  it('reports incomplete or malformed rows and sections without fabricating records', () => {
    expect(json({ progress: [{ id: 'sample-item' }, null], reviewState: {}, gameStats: 'sample: invalid' }).dropped)
      .toEqual(['gameStats', 'progress[0]', 'progress[0].date', 'progress[0].result', 'progress[1]', 'reviewState']);
    const results = Object.assign([...sample.gameStats!], { metadata: 'sample: hidden' });
    expect(json({ gameStats: results }).gameStats).toEqual(sample.gameStats);
    expect(json({ gameStats: results }).dropped).toEqual(['gameStats.metadata']);
    Object.defineProperty(results, '4294967295', { value: 'sample: metadata outside array indexes', enumerable: true });
    expect(json({ gameStats: results }).dropped).toEqual(['gameStats.4294967295', 'gameStats.metadata']);
  });

  it('never trims or deduplicates valid sample history during a download', () => {
    const games = [
      { game: 'pulse', day: '2020-01-01', solved: true, tries: 1 },
      ...sample.gameStats!, ...sample.gameStats!,
    ];
    expect(json({ gameStats: games }).gameStats).toEqual(games);
  });

  it('exports new game-result fields (streak, hints, specialFirst, offDay) in JSON and CSV, keeping them optional', () => {
    const currentRecords: ExportData['gameStats'] = [
      { game: 'vialo', day: '2026-11-01', solved: true, tries: 3, offDay: true },
      { game: 'cueword', day: '2026-11-02', solved: true, tries: 0, streak: true },
      { game: 'suture', day: '2026-11-03', solved: true, tries: 4, hints: 2, specialFirst: true },
      { game: 'triage', day: '2026-11-04', solved: false, tries: 5 },
    ];
    const result = json({ gameStats: currentRecords });
    expect(result.gameStats).toEqual(currentRecords);
    expect(result.dropped).toEqual([]);

    const csvRows = parseRows(file({ gameStats: currentRecords }, 'gameStats'));
    expect(csvRows).toEqual([
      ['game', 'day', 'solved', 'tries', 'streak', 'hints', 'specialFirst', 'offDay'],
      ['vialo', '2026-11-01', 'true', '3', '', '', '', 'true'],
      ['cueword', '2026-11-02', 'true', '0', 'true', '', '', ''],
      ['suture', '2026-11-03', 'true', '4', '', '2', 'true', ''],
      ['triage', '2026-11-04', 'false', '5', '', '', '', ''],
    ]);
  });

  it('drops rows with invalid new game-result fields and records them in dropped', () => {
    const invalidRecords = [
      { game: 'pulse', day: '2026-11-01', solved: true, tries: 3, streak: 'yes' },
      { game: 'suture', day: '2026-11-02', solved: true, tries: 1, hints: -1 },
      { game: 'suture', day: '2026-11-03', solved: true, tries: 1, specialFirst: 'true' },
      { game: 'vialo', day: '2026-11-04', solved: true, tries: 2, offDay: false },
    ];
    const result = json({ gameStats: invalidRecords });
    expect(result.gameStats).toEqual([]);
    expect(result.dropped).toEqual([
      'gameStats[0]', 'gameStats[0].streak',
      'gameStats[1]', 'gameStats[1].hints',
      'gameStats[2]', 'gameStats[2].specialFirst',
      'gameStats[3]', 'gameStats[3].offDay',
    ]);
  });

  it('does not mutate input or share arrays with the parsed download', () => {
    const input = structuredClone(sample);
    Object.freeze(input.profile);
    Object.freeze(input.onboarding);
    for (const rows of [input.progress!, input.reviewState!, input.gameStats!]) { rows.forEach(Object.freeze); Object.freeze(rows); }
    Object.freeze(input);
    const result = json(input);
    result.progress[0].id = 'sample: changed';
    result.gameStats.pop();
    exportCsv(input);
    expect(input).toEqual(sample);
  });

  it.each([
    ['2026-11-01', '2026-11-01'],
    ['2026-11-01T08:00:00Z', exportDate],
    [exportDate, exportDate],
  ])('uses the supplied export date %s, normalizing times to UTC', (date, normalized) => {
    expect(JSON.parse(exportJson({}, date)).exportDate).toBe(normalized);
  });
  it.each(['', '2026-02-30', 'sample: tomorrow', '0000-01-01'])('refuses an unusable export date %s without consulting a clock', date => {
    expect(() => exportJson({}, date)).toThrow('pass the export date as a real day or an ISO date and time.');
  });
});

describe('CSV export', () => {
  it('returns section files in fixed order with RFC 4180 record endings', () => {
    const files = exportCsv(sample);
    expect(files.map(entry => entry.fileName)).toEqual(['profile.csv', 'signInDetails.csv', 'account.csv', 'onboarding.csv', 'progress.csv', 'reviewState.csv', 'gameStats.csv', 'sudokuStats.csv', 'attempts.csv', 'examPlans.csv', 'reviewRows.csv', 'adaptiveBlocks.csv', 'adaptiveObjectives.csv', 'adaptiveDays.csv', 'reports.csv', 'sessions.csv', 'notebooks.csv', 'notebookPages.csv', 'notebookClips.csv', 'studyEvents.csv', 'dropped.csv']);
    expect(files.every(entry => entry.text.endsWith('\r\n'))).toBe(true);
    expect(parseRows(file(sample, 'progress'))).toEqual([
      ['id', 'result', 'date', 'deckId', 'progressVersion', 'course', 'examDate', 'done'],
      ['sample-item', 'true', '2026-10-31', '', '', '', '', ''],
    ]);
    expect(parseRows(file(sample, 'gameStats'))).toEqual([
      ['game', 'day', 'solved', 'tries', 'streak', 'hints', 'specialFirst', 'offDay'],
      ['pulse', '2026-10-31', 'false', '7', '', '', '', ''],
    ]);
  });

  it('preserves sample commas, quotes, Unicode and embedded LF/CRLF after parsing', () => {
    const displayName = 'Sample: "Ána", 王\nnext line\r\nlast line';
    const school = 'Sample: "School", East';
    const input = { profile: { displayName }, onboarding: { school } };
    expect(file(input, 'profile')).toContain('"Sample: ""Ána"", 王\nnext line\r\nlast line"');
    expect(parseRows(file(input, 'profile'))[1]).toEqual([displayName, '', '', '', '']);
    expect(parseRows(file(input, 'onboarding'))[1]).toEqual(['', '', '', school]);
  });

  it.each(['=1+1', '+1+1', '-1+1', '@sample', '\tsample', '\rsample', '\n=1+1'])('quotes formula-like sample cells as text: %j', value => {
    const input = {
      profile: { displayName: value, email: value }, onboarding: { course: value, school: value },
      progress: [{ id: value, result: value, date: '2026-10-31' }],
      reviewState: [{ id: value, nextDueDate: '2026-11-01', interval: 0 }],
      [value]: 'sample: private discarded value',
    };
    expect(parseRows(file(input, 'profile'))[1][0]).toBe(`'${value}`);
    expect(parseRows(file(input, 'profile'))[1][1]).toBe(`'${value}`);
    expect(parseRows(file(input, 'onboarding'))[1]).toEqual([`'${value}`, '', '', `'${value}`]);
    expect(parseRows(file(input, 'progress'))[1].slice(0, 2)).toEqual([`'${value}`, `'${value}`]);
    expect(parseRows(file(input, 'reviewState'))[1][0]).toBe(`'${value}`);
    expect(parseRows(file(input, 'dropped'))[1][0]).toBe(`'${value}`);
    // The lossless JSON remains exactly what the student supplied.
    expect(json(input).profile.displayName).toBe(value);
  });

  it('leaves ordinary sample punctuation alone, including existing apostrophes', () => {
    for (const value of ["'sample", 'sample: one + two', ' Sample Student ', 'sample@example.invalid']) {
      expect(parseRows(file({ profile: { displayName: value } }, 'profile'))[1][0]).toBe(value);
    }
  });

  it('includes only headers for empty sections and the empty dropped report', () => {
    const files = exportCsv({});
    expect(files).toHaveLength(21);
    expect(files.every(entry => parseRows(entry.text).length === 1)).toBe(true);
    expect(files[20]).toEqual({ fileName: 'dropped.csv', text: 'dropped\r\n' });
  });

  it('returns fresh files and the same stable output for repeated exports', () => {
    const first = exportCsv(sample);
    const second = exportCsv(sample);
    expect(first).toEqual(second);
    first[0].text = 'sample: changed';
    expect(exportCsv(sample)).toEqual(second);
  });
});

const id1 = '00000000-0000-4000-8000-000000000000';
const id2 = '00000000-0000-4000-8000-000000000001';
const account = {
  attempts: [{ itemVersionId: id1, picked: ['a', 'c'], correct: false, createdAt: '2026-11-01T01:00:00-07:00' }],
  examPlans: [{ course: 'med-surg-1', examDate: '2026-12-15', createdAt: '2026-10-31T12:00:00.5+00:00' }],
  reviewRows: [{ itemId: id2, level: 3, lastReviewed: '2026-10-30', nextReview: '2026-11-13', updatedAt: '2026-10-30T18:15:00-07:00' }],
};

describe('account study progress sections', () => {
  it('exports attempts, exam plans and review rows in fixed order with UTC timestamps', () => {
    const result = json(account);
    expect(result.attempts).toEqual([{ itemVersionId: id1, picked: ['a', 'c'], correct: false, createdAt: '2026-11-01T08:00:00.000Z' }]);
    expect(result.examPlans).toEqual([{ course: 'med-surg-1', examDate: '2026-12-15', createdAt: '2026-10-31T12:00:00.500Z' }]);
    expect(result.reviewRows).toEqual([{ ...account.reviewRows[0], updatedAt: '2026-10-31T01:15:00.000Z' }]);
    expect(result.dropped).toEqual([]);
    const reordered = { reviewRows: [{ updatedAt: account.reviewRows[0].updatedAt, nextReview: '2026-11-13', lastReviewed: '2026-10-30', level: 3, itemId: id2 }], attempts: [{ createdAt: account.attempts[0].createdAt, correct: false, picked: ['a', 'c'], itemVersionId: id1 }], examPlans: account.examPlans };
    expect(exportJson(reordered, exportDate)).toBe(exportJson(account, exportDate));
  });

  it('keeps the guest reviewState section separate from reviewRows', () => {
    const result = json({ ...account, reviewState: sample.reviewState });
    expect(result.reviewState).toEqual(sample.reviewState);
    expect(result.reviewRows).toEqual([{ ...account.reviewRows[0], updatedAt: '2026-10-31T01:15:00.000Z' }]);
  });

  it('writes a CSV file per section, joining picked letters and keeping row order', () => {
    expect(parseRows(file(account, 'attempts'))).toEqual([
      ['itemVersionId', 'picked', 'correct', 'createdAt'], [id1, 'a;c', 'false', '2026-11-01T08:00:00.000Z'],
    ]);
    expect(parseRows(file(account, 'examPlans'))).toEqual([['course', 'examDate', 'createdAt'], ['med-surg-1', '2026-12-15', '2026-10-31T12:00:00.500Z']]);
    expect(parseRows(file(account, 'reviewRows'))).toEqual([['itemId', 'level', 'lastReviewed', 'nextReview', 'updatedAt'], [id2, '3', '2026-10-30', '2026-11-13', '2026-10-31T01:15:00.000Z']]);
    expect(file(account, 'attempts').endsWith('\r\n')).toBe(true);
  });

  it.each([
    ['uppercase', '00000000-0000-4000-8000-00000000000A'],
    ['too short', '00000000-0000-4000-8000-00000000000'],
    ['not hex', '0000000g-0000-4000-8000-000000000000'],
    ['no dashes', '00000000000040008000000000000000'],
    ['bad variant', '00000000-0000-4000-c000-000000000000'],
    ['padded', ` ${id1}`],
    ['formula', '=1+1'],
  ])('rejects a %s uuid by field and row, never by value', (_name, bad) => {
    const result = json({ attempts: [{ ...account.attempts[0], itemVersionId: bad }], reviewRows: [{ ...account.reviewRows[0], itemId: bad }] });
    expect(result.attempts).toEqual([]);
    expect(result.reviewRows).toEqual([]);
    expect(result.dropped).toEqual(['attempts[0]', 'attempts[0].itemVersionId', 'reviewRows[0]', 'reviewRows[0].itemId']);
    expect(JSON.stringify(result)).not.toContain(bad.trim() || 'x');
  });

  it.each([[[]], [['f']], [['A']], [['a', 'a']], [['a', 'b', 'c', 'd', 'e', 'a']], [['ab']], [[1]], ['a'], [null], [{ 0: 'a', length: 1 }], [[undefined]]])('rejects invalid picked %j', picked => {
    const result = json({ attempts: [{ ...account.attempts[0], picked }, account.attempts[0]] });
    expect(result.attempts).toHaveLength(1);
    expect(result.dropped).toEqual(['attempts[0]', 'attempts[0].picked']);
  });

  it('accepts one to five distinct letters in the order given', () => {
    for (const picked of [['e'], ['d', 'b'], ['a', 'b', 'c', 'd', 'e']]) {
      expect(json({ attempts: [{ ...account.attempts[0], picked }] }).attempts[0].picked).toEqual(picked);
    }
  });

  it('never runs a getter inside picked and refuses sparse or decorated arrays', () => {
    const getter: string[] = [];
    Object.defineProperty(getter, '0', { enumerable: true, get: () => { throw new Error('must not read'); } });
    const sparse = ['a']; sparse.length = 2;
    const decorated = Object.assign(['a'], { extra: 'b' });
    for (const picked of [getter, sparse, decorated]) {
      expect(json({ attempts: [{ ...account.attempts[0], picked }] }).dropped).toEqual(['attempts[0]', 'attempts[0].picked']);
    }
  });

  it('does not share or mutate the picked array', () => {
    const input = structuredClone(account);
    Object.freeze(input.attempts[0].picked);
    const result = json(input);
    result.attempts[0].picked.push('e');
    expect(input.attempts[0].picked).toEqual(['a', 'c']);
  });

  it.each(['correct', 'createdAt'])('rejects a bad attempts %s and reports it with its row', field => {
    const bad = { ...account.attempts[0], [field]: field === 'correct' ? 'yes' : '2026-02-30T00:00:00Z' };
    const result = json({ attempts: [account.attempts[0], bad] });
    expect(result.attempts).toHaveLength(1);
    expect(result.dropped).toEqual(['attempts[1]', `attempts[1].${field}`]);
  });

  it('reports a missing attempts field and row', () => {
    expect(json({ attempts: [{ itemVersionId: id1 }] }).dropped).toEqual(['attempts[0]', 'attempts[0].correct', 'attempts[0].createdAt', 'attempts[0].picked']);
  });

  it.each([
    ['uppercase', 'Med-Surg'], ['leading hyphen', '-med'], ['trailing hyphen', 'med-'], ['double hyphen', 'med--surg'],
    ['space', 'med surg'], ['empty', ''], ['too long', 'a'.repeat(81)], ['formula', '=cmd'], ['number', 5],
  ])('rejects a %s course', (_name, course) => {
    const result = json({ examPlans: [{ ...account.examPlans[0], course }] });
    expect(result.examPlans).toEqual([]);
    expect(result.dropped).toEqual(['examPlans[0]', 'examPlans[0].course']);
  });

  it('accepts a course of exactly 80 characters and a single word', () => {
    for (const course of ['a'.repeat(80), 'fundamentals']) expect(json({ examPlans: [{ ...account.examPlans[0], course }] }).examPlans[0].course).toBe(course);
  });

  it.each(['2026-02-30', '2026-13-01', '12/15/2026', '2026-12-15T00:00:00Z', null, 20261215])('rejects exam date %j', examDate => {
    expect(json({ examPlans: [{ ...account.examPlans[0], examDate }] }).dropped).toEqual(['examPlans[0]', 'examPlans[0].examDate']);
  });

  it.each([-1, 4, 1.5, '2', null, NaN, Infinity])('rejects review level %j', badLevel => {
    expect(json({ reviewRows: [{ ...account.reviewRows[0], level: badLevel }] }).dropped).toEqual(['reviewRows[0]', 'reviewRows[0].level']);
  });
  it.each([0, 1, 2, 3])('accepts review level %i', okLevel => {
    expect(json({ reviewRows: [{ ...account.reviewRows[0], level: okLevel }] }).reviewRows[0].level).toBe(okLevel);
  });
  it('rejects bad review days by field and row', () => {
    const result = json({ reviewRows: [{ ...account.reviewRows[0], lastReviewed: '2026-02-30', nextReview: 'soon' }] });
    expect(result.dropped).toEqual(['reviewRows[0]', 'reviewRows[0].lastReviewed', 'reviewRows[0].nextReview']);
  });

  it('drops unknown fields such as userId, rationale and key by name only', () => {
    const hidden = 'sample: discarded private value';
    const input = {
      attempts: [{ ...account.attempts[0], userId: hidden, rationale: hidden, key: hidden }],
      examPlans: [{ ...account.examPlans[0], userId: hidden, id: hidden }],
      reviewRows: [{ ...account.reviewRows[0], userId: hidden, userEmail: hidden }],
    };
    const result = json(input);
    expect(result.dropped).toEqual([
      'attempts[0].key', 'attempts[0].rationale', 'attempts[0].userId', 'examPlans[0].id', 'examPlans[0].userId',
      'reviewRows[0].userEmail', 'reviewRows[0].userId',
    ]);
    expect({ ...result, dropped: [] }).toEqual({ ...json(account), dropped: [] });
    const everything = exportJson(input, exportDate) + exportCsv(input).map(entry => entry.text).join('');
    expect(everything).not.toContain(hidden);
  });

  it('neutralises formulas in every new CSV cell, and refuses them as values', () => {
    // A valid course or letter can never start with a formula character, so formulas are refused at validation...
    const formula = '=HYPERLINK("http://example.invalid")';
    const bad = { attempts: [{ ...account.attempts[0], picked: [formula] }], examPlans: [{ ...account.examPlans[0], course: formula }] };
    expect(file(bad, 'attempts')).toBe('itemVersionId,picked,correct,createdAt\r\n');
    expect(file(bad, 'examPlans')).toBe('course,examDate,createdAt\r\n');
    expect(exportCsv(bad).map(entry => entry.text).join('')).not.toContain('HYPERLINK');
    // ...and unknown section names that start with one are neutralised in the dropped report.
    for (const lead of ['=', '+', '-', '@', '\t', '\r', '\n']) {
      const rows = parseRows(file({ ...account, [`${lead}cmd`]: 'x' }, 'dropped'));
      expect(rows).toEqual([['dropped'], [`'${lead}cmd`]]);
    }
  });

  it('caps examPlans at 10 rows and reports the rest without reading it', () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({ ...account.examPlans[0], course: `course-${index}`, userId: 'x' }));
    const result = json({ examPlans: rows });
    expect(result.examPlans.map((row: { course: string }) => row.course)).toEqual(rows.slice(0, 10).map(row => row.course));
    expect(result.dropped).toContain('examPlans[10+]');
    expect(json({ examPlans: rows.slice(0, 10) }).dropped).not.toContain('examPlans[10+]');
  });

  it.each([['attempts', account.attempts[0]], ['reviewRows', account.reviewRows[0]]])('caps %s at 50,000 rows and reports truncation', (section, row) => {
    const exact = Array.from({ length: 50_000 }, () => row);
    const exactResult = json({ [section]: exact });
    expect(exactResult[section]).toHaveLength(50_000);
    expect(exactResult.dropped).toEqual([]);
    const over = [...exact, row, row];
    const result = json({ [section]: over });
    expect(result[section]).toHaveLength(50_000);
    expect(result.dropped).toEqual([`${section}[50000+]`]);
    expect(parseRows(file({ [section]: over }, section))).toHaveLength(50_001);
  }, 60_000); // This intentionally exercises the 50,000-row export boundary on small CI runners.

  it('refuses non-array account sections without fabricating rows', () => {
    expect(json({ attempts: {}, examPlans: 'x', reviewRows: null }).dropped).toEqual(['attempts', 'examPlans', 'reviewRows']);
  });
});

const report = {
  id: id1, page: '/learn/study-skills/questions', itemId: id2, itemVersionId: id1, reason: 'wrong-fact',
  comment: 'sample comment, with "quotes"', pageUrl: 'https://cueory.app/learn/study-skills/questions#q2',
  context: { app: 'abc123', device: 'phone', viewport: '390x844', online: true }, createdAt: '2026-11-01T01:00:00-07:00',
};

describe('the student\'s own reports (D-88)', () => {
  it('exports them in JSON with UTC timestamps and in a reports.csv file', () => {
    expect(json({ reports: [report, { ...report, id: id2, itemId: null, itemVersionId: null, comment: null, reason: 'other' }] }).reports).toEqual([
      { ...report, createdAt: '2026-11-01T08:00:00.000Z' },
      { ...report, id: id2, itemId: null, itemVersionId: null, comment: null, reason: 'other', createdAt: '2026-11-01T08:00:00.000Z' },
    ]);
    expect(parseRows(file({ reports: [report] }, 'reports'))).toEqual([
      ['id', 'page', 'itemId', 'itemVersionId', 'reason', 'comment', 'pageUrl', 'context', 'createdAt'],
      [id1, '/learn/study-skills/questions', id2, id1, 'wrong-fact', 'sample comment, with "quotes"',
        'https://cueory.app/learn/study-skills/questions#q2', '{"app":"abc123","device":"phone","viewport":"390x844","online":true}', '2026-11-01T08:00:00.000Z'],
    ]);
  });

  it('keeps the page address and device details, and writes null for a report that has none', () => {
    const { pageUrl, context, ...old } = report;
    expect(pageUrl).toBeDefined(); expect(context).toBeDefined();
    expect(json({ reports: [old] }).reports).toEqual([{ ...old, pageUrl: null, context: null, createdAt: '2026-11-01T08:00:00.000Z' }]);
    for (const bad of [{ pageUrl: 'https://cueory.app/x?code=1' }, { pageUrl: 'ftp://cueory.app/x' }, { context: { email: 'a@b.co' } },
      { context: { app: { nested: true } } }]) {
      const result = json({ reports: [{ ...report, ...bad }] });
      expect(result.reports).toEqual([]);
      expect(result.dropped[0]).toBe('reports[0]');
    }
  });

  it('has no reports section content unless the caller supplies one', () => {
    expect(json({}).reports).toEqual([]);
    expect(file({}, 'reports')).toBe('id,page,itemId,itemVersionId,reason,comment,pageUrl,context,createdAt\r\n');
  });

  it('drops the admin fields by name, never by value', () => {
    const hidden = 'sample: discarded private value';
    const result = json({ reports: [{ ...report, userId: hidden, user_id: hidden, status: 'handled', handledAt: hidden }] });
    expect(result.reports).toEqual([{ ...report, createdAt: '2026-11-01T08:00:00.000Z' }]);
    expect(result.dropped).toEqual(['reports[0].handledAt', 'reports[0].status', 'reports[0].userId', 'reports[0].user_id']);
    expect(JSON.stringify(result)).not.toContain(hidden);
    expect(file({ reports: [{ ...report, userId: hidden, status: 'handled' }] }, 'reports')).not.toContain(hidden);
  });

  it.each([
    ['id', 'not-a-uuid'], ['page', 'https://evil.example/x'], ['page', '//evil.example'], ['page', 'learn'], ['page', '/a b'],
    ['page', '/' + 'a'.repeat(200)], ['page', ''], ['reason', 'rude'], ['reason', null], ['comment', ''], ['comment', 'a'.repeat(1001)],
    ['comment', 'bad \u0007 comment'], ['comment', 5], ['itemId', 'x'], ['itemVersionId', 7], ['createdAt', 'yesterday'], ['createdAt', null],
  ])('refuses a report whose %s is %j', (field, value) => {
    const result = json({ reports: [{ ...report, [field]: value }] });
    expect(result.reports).toEqual([]);
    expect(result.dropped).toEqual(['reports[0]', `reports[0].${field}`]);
  });

  it('accepts the limits exactly: a 200-character page and a 1,000-character comment', () => {
    const edge = { ...report, page: '/' + 'a'.repeat(199), comment: '😀'.repeat(1000) };
    expect(json({ reports: [edge] }).reports).toHaveLength(1);
  });

  it('neutralizes a spreadsheet formula in a comment in the CSV only', () => {
    const formula = '=HYPERLINK("https://evil.example")';
    expect(json({ reports: [{ ...report, comment: formula }] }).reports[0].comment).toBe(formula);
    expect(parseRows(file({ reports: [{ ...report, comment: formula }] }, 'reports'))[1][5]).toBe(`'${formula}`);
  });

  it('caps reports at 10,000 rows and reports truncation', () => {
    const rows = Array.from({ length: 10_001 }, () => report);
    const result = json({ reports: rows });
    expect(result.reports).toHaveLength(10_000);
    expect(result.dropped).toEqual(['reports[10000+]']);
  });

  it('refuses a non-array reports section without fabricating rows', () => {
    expect(json({ reports: {} }).dropped).toEqual(['reports']);
  });
});

const studyEvent = {
  itemId: id2, itemVersionId: id1, kind: 'marked', msOnItem: 4200, mark: 'know',
  at: '2026-11-01T00:59:58.123456-07:00', createdAt: '2026-11-01T08:00:00+00:00',
};

describe('the student\'s own study events (Task 140)', () => {
  it('exports them in JSON with UTC times, keeping microseconds, and in a studyEvents.csv file', () => {
    const skip = { ...studyEvent, kind: 'skipped', mark: null, msOnItem: 0 };
    const result = json({ studyEvents: [studyEvent, skip] });
    expect(result.studyEvents).toEqual([
      { ...studyEvent, at: '2026-11-01T07:59:58.123456Z', createdAt: '2026-11-01T08:00:00.000Z' },
      { ...skip, at: '2026-11-01T07:59:58.123456Z', createdAt: '2026-11-01T08:00:00.000Z' },
    ]);
    expect(result.dropped).toEqual([]);
    expect(parseRows(file({ studyEvents: [studyEvent, skip] }, 'studyEvents'))).toEqual([
      ['itemId', 'itemVersionId', 'kind', 'msOnItem', 'mark', 'at', 'createdAt'],
      [id2, id1, 'marked', '4200', 'know', '2026-11-01T07:59:58.123456Z', '2026-11-01T08:00:00.000Z'],
      [id2, id1, 'skipped', '0', '', '2026-11-01T07:59:58.123456Z', '2026-11-01T08:00:00.000Z'],
    ]);
  });

  it('has only the header unless the caller supplies events', () => {
    expect(json({}).studyEvents).toEqual([]);
    expect(file({}, 'studyEvents')).toBe('itemId,itemVersionId,kind,msOnItem,mark,at,createdAt\r\n');
  });

  it('drops the user id and the row id by name, never by value', () => {
    const hidden = 'sample: discarded private value';
    const result = json({ studyEvents: [{ ...studyEvent, userId: hidden, user_id: hidden, id: hidden }] });
    expect(result.studyEvents).toHaveLength(1);
    expect(result.dropped).toEqual(['studyEvents[0].id', 'studyEvents[0].userId', 'studyEvents[0].user_id']);
    expect(JSON.stringify(result) + file({ studyEvents: [{ ...studyEvent, userId: hidden }] }, 'studyEvents')).not.toContain(hidden);
  });

  it.each([
    ['itemId', 'sample-item'], ['itemVersionId', null], ['kind', 'viewed'], ['kind', null], ['msOnItem', -1],
    ['msOnItem', 1_800_001], ['msOnItem', 1.5], ['msOnItem', '100'], ['mark', 'maybe'], ['mark', 5],
    ['at', 'yesterday'], ['at', '2026-02-30T00:00:00Z'], ['createdAt', null],
  ])('refuses a study event whose %s is %j', (field, value) => {
    const result = json({ studyEvents: [{ ...studyEvent, [field]: value }] });
    expect(result.studyEvents).toEqual([]);
    expect(result.dropped).toEqual(['studyEvents[0]', `studyEvents[0].${field}`]);
  });

  it('accepts the limits exactly: 0 and 30 minutes on an item', () => {
    for (const msOnItem of [0, 1_800_000]) expect(json({ studyEvents: [{ ...studyEvent, msOnItem }] }).studyEvents).toHaveLength(1);
  });

  it('has no row cap: a list of more than 200,000 events is exported whole', () => {
    const rows = Array.from({ length: 200_001 }, () => studyEvent);
    const result = json({ studyEvents: rows });
    expect(result.studyEvents).toHaveLength(200_001);
    expect(result.dropped).toEqual([]);
  }, 60_000);

  it('refuses a non-array studyEvents section without fabricating rows', () => {
    expect(json({ studyEvents: {} }).dropped).toEqual(['studyEvents']);
  });
});

describe('study events written page by page (StudyEventPages, Task 140)', () => {
  const skip = { ...studyEvent, kind: 'skipped', mark: null, msOnItem: 0 };
  const bad = { ...studyEvent, kind: 'viewed' };
  const batches = [[studyEvent, bad], [skip, { ...skip, userId: 'sample: private' }], [], [bad, studyEvent]];
  const paged = () => {
    const pages = new StudyEventPages();
    for (const batch of batches) pages.add(batch);
    return pages;
  };
  const everything = { ...sample, attempts: [], studyEvents: batches.flat() };

  it('gives exactly the same JSON and CSV files as the same events in one list', async () => {
    const pages = paged();
    expect(pages.count).toBe(4);
    const text = await exportJsonBlob({ ...everything, studyEvents: pages }, exportDate).text();
    expect(text).toBe(exportJson(everything, exportDate));
    expect(JSON.parse(text).dropped).toEqual(['studyEvents[1]', 'studyEvents[1].kind', 'studyEvents[3].userId', 'studyEvents[4]', 'studyEvents[4].kind']);
    const blobs = exportCsvBlobs({ ...everything, studyEvents: pages });
    const texts = exportCsv(everything);
    expect(blobs.map(entry => entry.fileName)).toEqual(texts.map(entry => entry.fileName));
    for (const [index, entry] of blobs.entries()) expect(await entry.blob.text()).toBe(texts[index]!.text);
  });

  it('matches exportJson for no events, one event and empty pages', async () => {
    for (const batch of [[], [studyEvent]]) {
      const pages = new StudyEventPages();
      pages.add([]);
      pages.add(batch);
      pages.add([]);
      expect(await exportJsonBlob({ studyEvents: pages }, exportDate).text()).toBe(exportJson({ studyEvents: batch }, exportDate));
    }
  });

  it('keeps no rows: changing a page after it was added changes nothing', async () => {
    const page = [{ ...studyEvent }];
    const pages = new StudyEventPages();
    pages.add(page);
    page[0]!.kind = 'viewed';
    page.push({ ...studyEvent });
    expect(await exportJsonBlob({ studyEvents: pages }, exportDate).text()).toBe(exportJson({ studyEvents: [studyEvent] }, exportDate));
  });

  it('is built from one Blob per page, never one joined array or string', () => {
    const { text } = paged().written();
    expect(text.json).toHaveLength(3);
    expect(text.csv).toHaveLength(3);
    for (const part of [...text.json, ...text.csv]) expect(part).toBeInstanceOf(Blob);
  });

  it('downloads only as Blobs, since a long history may not fit in one string', () => {
    expect(() => exportJson({ studyEvents: paged() }, exportDate)).toThrow('exportJsonBlob');
    expect(() => exportCsv({ studyEvents: paged() })).toThrow('exportCsvBlobs');
    expect(() => new StudyEventPages().add({} as unknown as unknown[])).toThrow(TypeError);
  });
});


describe('the sign-in record and sessions (Task 309)', () => {
  const googleData = {
    sub: '100000000000000000001', name: 'Sample Student', email: 'sample@example.invalid', email_verified: true,
    picture: 'https://example.invalid/photo.png', custom_claims: { hd: 'example.invalid' },
  };
  const account = {
    createdAt: '2026-10-01T12:00:00.123456+00:00', lastSignInAt: null, providers: ['google', 'email'],
    userMetadata: googleData,
    identities: [{ provider: 'google', identityData: googleData, createdAt: '2026-10-01T12:00:00Z', lastSignInAt: null }],
  } satisfies ExportData['account'];
  const session = {
    createdAt: '2026-11-01T08:00:00+00:00', updatedAt: null, notAfter: null, userAgent: 'sample browser', ip: '2001:db8::1',
  } satisfies NonNullable<ExportData['sessions']>[number];

  it('keeps Google\'s details as JSON, in UTC, and lists them one field per line in account.csv', () => {
    const exported = json({ account, sessions: [session] });
    expect(exported.account).toEqual({ ...account, createdAt: '2026-10-01T12:00:00.123456Z',
      identities: [{ ...account.identities[0], createdAt: '2026-10-01T12:00:00.000Z' }] });
    expect(exported.sessions).toEqual([{ ...session, createdAt: '2026-11-01T08:00:00.000Z' }]);
    expect(exported.dropped).toEqual([]);
    expect(parseRows(file({ account }, 'account'))).toEqual([
      ['field', 'value'],
      ['createdAt', '2026-10-01T12:00:00.123456Z'],
      ['lastSignInAt', ''],
      ['providers', 'google;email'],
      ['userMetadata.sub', '100000000000000000001'],
      ['userMetadata.name', 'Sample Student'],
      ['userMetadata.email', 'sample@example.invalid'],
      ['userMetadata.email_verified', 'true'],
      ['userMetadata.picture', 'https://example.invalid/photo.png'],
      ['userMetadata.custom_claims.hd', 'example.invalid'],
      ['identities[0].provider', 'google'],
      ['identities[0].identityData.sub', '100000000000000000001'],
      ['identities[0].identityData.name', 'Sample Student'],
      ['identities[0].identityData.email', 'sample@example.invalid'],
      ['identities[0].identityData.email_verified', 'true'],
      ['identities[0].identityData.picture', 'https://example.invalid/photo.png'],
      ['identities[0].identityData.custom_claims.hd', 'example.invalid'],
      ['identities[0].createdAt', '2026-10-01T12:00:00.000Z'],
      ['identities[0].lastSignInAt', ''],
    ]);
    expect(parseRows(file({ sessions: [session] }, 'sessions'))).toEqual([
      ['createdAt', 'updatedAt', 'notAfter', 'userAgent', 'ip'],
      ['2026-11-01T08:00:00.000Z', '', '', 'sample browser', '2001:db8::1'],
    ]);
  });

  it('drops bad sign-in fields by name and never copies a getter or a __proto__ key into an object prototype', () => {
    const tricky = JSON.parse('{"__proto__": {"polluted": true}, "name": "Sample"}');
    const withGetter = { ...googleData };
    Object.defineProperty(withGetter, 'email', { get: () => { throw Error('getter ran'); }, enumerable: true });
    const result = json({
      account: { ...account, providers: ['Not A Name'], userMetadata: tricky, extra: 'private',
        identities: [{ ...account.identities[0], identityData: withGetter }, { ...account.identities[0], userId: 'private' }] },
      sessions: [{ ...session, id: 'private' }, { ...session, ip: 7 }],
    });
    expect(result.account.userMetadata).toEqual(tricky);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(result.account.providers).toBeUndefined();
    expect(result.account.identities).toEqual([{ ...account.identities[0], createdAt: '2026-10-01T12:00:00.000Z' }]);
    expect(result.sessions).toEqual([{ ...session, createdAt: '2026-11-01T08:00:00.000Z' }]);
    expect(result.dropped).toEqual([
      'account.extra', 'account.identities[0]', 'account.identities[0].identityData', 'account.identities[1].userId',
      'account.providers', 'sessions[0].id', 'sessions[1]', 'sessions[1].ip',
    ]);
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it('keeps the first 20 identities and names the rest', () => {
    const result = json({ account: { identities: Array(21).fill(account.identities[0]) } });
    expect(result.account.identities).toHaveLength(20);
    expect(result.dropped).toEqual(['account.identities[20+]']);
  });
});

describe('notebook sections', () => {
  const when = '2026-11-01T08:00:00.000Z';
  const nb = '00000000-0000-4000-8000-0000000000a0';
  const pg = '00000000-0000-4000-8000-0000000000a1';
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Heart rate, "beats" per minute' }] }] };
  const data = {
    notebooks: [{ id: nb, kind: 'lab', courseId: null, title: 'Saved from anatomy lab', createdAt: when, updatedAt: when }],
    notebookPages: [{ id: pg, notebookId: nb, parentId: null, title: 'Heart', doc, trashedAt: null, revision: 1, createdAt: when, updatedAt: when }],
    notebookClips: [
      { id: '00000000-0000-4000-8000-0000000000a2', pageId: pg, kind: 'image', textContent: null, imagePath: '/a.png',
        sourcePath: '/anatomy', sourceTitle: 'Anatomy lab', createdAt: when },
      { id: '00000000-0000-4000-8000-0000000000a3', pageId: pg, kind: 'image', textContent: null, imagePath: 'https://evil.example/a.png',
        sourcePath: '/anatomy', sourceTitle: 'Anatomy lab', createdAt: when },
    ],
  };

  it('keeps every page with its full text and every clip with where it came from', () => {
    const exported = JSON.parse(exportJson(data, when));
    expect(exported.notebooks).toEqual(data.notebooks);
    expect(exported.notebookPages).toEqual(data.notebookPages);
    expect(exported.notebookClips).toEqual([data.notebookClips[0]]);
    expect(exported.dropped).toEqual(['notebookClips[1]', 'notebookClips[1].imagePath']);
  });

  it('refuses a page whose text refers to itself, and keeps the rest', () => {
    const loop: Record<string, unknown> = { type: 'doc' };
    loop.content = [loop];
    const exported = JSON.parse(exportJson({ ...data, notebookPages: [{ ...data.notebookPages[0], doc: loop }, data.notebookPages[0]] }, when));
    expect(exported.notebookPages).toEqual(data.notebookPages);
    expect(exported.dropped).toContain('notebookPages[0].doc');
  });

  it('writes a page\'s text as one JSON cell', () => {
    const pages = exportCsv(data).find(entry => entry.fileName === 'notebookPages.csv')!;
    const rows = parseRows(pages.text);
    expect(rows[0]).toEqual(['id', 'notebookId', 'parentId', 'title', 'doc', 'trashedAt', 'revision', 'createdAt', 'updatedAt']);
    expect(JSON.parse(rows[1]![4]!)).toEqual(doc);
  });
});

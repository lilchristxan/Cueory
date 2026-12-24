import { describe, expect, it } from 'vitest';
import { answerFor, checkCaption, clockName, EMPTY_UI, endLine, feedOpener, firstTryLine, moveIndex, nextName, patientName, supplyName, trackerItems } from '../../src/lib/medkit/caseui';
import type { CaseStep, DrugLabelData } from '../../src/lib/medkit/types';

const base = { id: 's', right: 'medication' as const, title: 'T', prompt: 'P', feedRight: 'r', feedWrong: 'w' };

describe('answerFor', () => {
  it('is null until something is chosen, for every kind', () => {
    const steps: CaseStep[] = [
      { ...base, kind: 'pick-supply', options: ['a'], answer: 'a' },
      { ...base, kind: 'pick-syringe', options: ['tb-1ml'], answer: 'tb-1ml' },
      { ...base, kind: 'draw-dose', syringe: 'tb-1ml', label: 'a', target: 0.5 },
      { ...base, kind: 'count-tablets', label: 'a', pill: { shape: 'round', color: 'white', scored: true }, splittable: true, targetHalves: 3, holdText: 'Hold', splitRefused: 'No' },
      { ...base, kind: 'pick-site', view: 'front', answer: ['deltoid-left'] },
      { ...base, kind: 'check-label', check: 1, moment: 'm', label: 'a', mismatch: null },
    ];
    for (const s of steps) expect(answerFor(s, EMPTY_UI)).toBeNull();
  });

  it('builds the answer each kind hands in', () => {
    expect(answerFor({ ...base, kind: 'pick-time', clocks: [], answer: 'c1' }, { ...EMPTY_UI, id: 'c1' })).toEqual({ kind: 'pick-time', id: 'c1' });
    expect(answerFor({ ...base, kind: 'pick-choice', options: [], answer: 'x' }, { ...EMPTY_UI, id: 'x' })).toEqual({ kind: 'pick-choice', id: 'x' });
    expect(answerFor({ ...base, kind: 'draw-dose', syringe: 'tb-1ml', label: 'a', target: 0.5 }, { ...EMPTY_UI, value: 0.45 })).toEqual({ kind: 'draw-dose', value: 0.45 });
    expect(answerFor({ ...base, kind: 'count-tablets', label: 'a', pill: { shape: 'oval', color: 'pink', scored: false }, splittable: false, targetHalves: null, holdText: 'Hold', splitRefused: 'No' }, { ...EMPTY_UI, halves: 2 })).toEqual({ kind: 'count-tablets', halves: 2 });
    expect(answerFor({ ...base, kind: 'pick-site', view: 'back', answer: ['ventrogluteal-left'] }, { ...EMPTY_UI, site: 'ventrogluteal-right' })).toEqual({ kind: 'pick-site', site: 'ventrogluteal-right' });
    expect(answerFor({ ...base, kind: 'check-label', check: 2, moment: 'm', label: 'a', mismatch: 'exp' }, { ...EMPTY_UI, verdict: 'exp' })).toEqual({ kind: 'check-label', verdict: 'exp' });
    expect(answerFor({ ...base, kind: 'check-label', check: 2, moment: 'm', label: 'a', mismatch: null }, { ...EMPTY_UI, verdict: 'match' })).toEqual({ kind: 'check-label', verdict: 'match' });
  });
});

describe('trackerItems', () => {
  it('keeps the given order and marks done and current', () => {
    const items = trackerItems([{ id: 'patient', name: 'Patient' }, { id: 'medication', name: 'Medication' }, { id: 'dose', name: 'Dose' }], ['medication'], 'dose');
    expect(items.map((i) => i.id)).toEqual(['patient', 'medication', 'dose']);
    expect(items.map((i) => i.done)).toEqual([false, true, false]);
    expect(items.map((i) => i.current)).toEqual([false, false, true]);
  });
  it('has no current right on the end screen', () => {
    expect(trackerItems([{ id: 'time', name: 'Time' }], ['time'], null)[0]).toEqual({ id: 'time', name: 'Time', done: true, current: false });
  });
});

describe('words on screen', () => {
  it('captions a label check', () => {
    expect(checkCaption(1, 'Taking it from the drawer')).toBe('Check 1 of 3 · Taking it from the drawer');
    expect(checkCaption(3, 'At the bedside')).toBe('Check 3 of 3 · At the bedside');
  });
  it('ends a case by its kind', () => {
    expect(endLine({ kind: 'injection' })).toBe('All seven rights checked.');
    expect(endLine({ kind: 'oral' })).toBe('All seven rights checked.');
    expect(endLine({ kind: 'three-checks' })).toBe('All three checks done.');
  });
  it('counts first tries', () => {
    expect(firstTryLine(6, 8)).toBe('6 of 8 steps right on the first try.');
    expect(firstTryLine(1, 1)).toBe('1 of 1 step right on the first try.');
  });
  it('names the forward button and the feedback', () => {
    expect(nextName(0, 3)).toBe('Next');
    expect(nextName(2, 3)).toBe('Finish');
    expect(feedOpener(true)).toBe('Correct.');
    expect(feedOpener(false)).toBe('Not yet.');
  });
  it('names cards for screen readers', () => {
    const l = { generic: 'samplamide', form: 'Injection', strength: '5,000 units/mL', contents: '1 mL single-dose vial' } as DrugLabelData;
    expect(supplyName(l)).toBe('samplamide, Injection, 5,000 units/mL, 1 mL single-dose vial');
    // The expiry is part of the name, so an expired vial and a good one never sound the same to a screen reader.
    expect(supplyName({ ...l, exp: '03/2028' })).toBe('samplamide, Injection, 5,000 units/mL, 1 mL single-dose vial, expires 03/2028');
    expect(supplyName({ ...l, exp: '03/2028' })).not.toBe(supplyName({ ...l, exp: '01/2024' }));
    expect(patientName({ id: 'p', name: 'DOE, Jan A.', dob: '01/02/1980', mrn: '1', allergies: [] })).toBe('DOE, Jan A., born 01/02/1980');
    expect(clockName({ id: 'c', hour24: 21, minute: 0, face: 'wall' })).toBe('Wall clock showing 9:00');
    expect(clockName({ id: 'c', hour24: 0, minute: 5, face: 'digital' })).toBe('Digital clock showing 12:05 AM');
    expect(clockName({ id: 'c', hour24: 12, minute: 30, face: 'watch' })).toBe('Wristwatch showing 12:30');
  });
});

describe('moveIndex', () => {
  it('moves like native radios and wraps', () => {
    expect(moveIndex(0, 'ArrowRight', 3)).toBe(1);
    expect(moveIndex(2, 'ArrowDown', 3)).toBe(0);
    expect(moveIndex(0, 'ArrowLeft', 3)).toBe(2);
    expect(moveIndex(1, 'ArrowUp', 3)).toBe(0);
    expect(moveIndex(1, 'Home', 3)).toBe(0);
    expect(moveIndex(0, 'End', 3)).toBe(2);
    expect(moveIndex(0, 'a', 3)).toBeNull();
    expect(moveIndex(0, 'ArrowRight', 0)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import {
  ADAPTIVE_STORAGE_KEY, capEvents, clearAdaptive, emptyAdaptive, MAX_EVENTS, MAX_PER_ITEM, parseAdaptive, readAdaptive,
  recordAdaptiveEvent, saveAdaptive, type AdaptiveEvent,
} from '../../src/scripts/adaptivestore';
import { exportProgress, emptyProgress, forgetProgress, PROGRESS_STORAGE_KEY } from '../../src/scripts/progress';
import type { KeyValueStorage } from '../../src/scripts/storage';

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v), removeItem: (k) => void delete data[k] };
}

const event = (over: Partial<AdaptiveEvent> = {}): AdaptiveEvent => ({
  course: 'med-math', module: 'mm1', lesson: 'mm1-l01', concept: 'mm1-l01', level: 'apply', item: 'item-1',
  correct: true, day: '2026-11-29', at: Date.UTC(2026, 10, 29, 12), ...over,
});

describe('adaptive store', () => {
  it('uses a versioned key and starts empty', () => {
    expect(ADAPTIVE_STORAGE_KEY).toBe('cueory-adaptive');
    expect(parseAdaptive(null)).toEqual(emptyAdaptive());
    expect(readAdaptive(undefined)).toEqual(emptyAdaptive());
  });

  it('round-trips a saved event', () => {
    const storage = memoryStorage();
    expect(recordAdaptiveEvent(storage, event())?.events).toHaveLength(1);
    expect(readAdaptive(storage).events).toEqual([event()]);
  });

  it('drops malformed text, wrong versions and bad events one by one', () => {
    expect(parseAdaptive('{nope')).toEqual(emptyAdaptive());
    expect(parseAdaptive(JSON.stringify({ version: 2, events: [event()] }))).toEqual(emptyAdaptive());
    expect(parseAdaptive(JSON.stringify({ version: 1, events: 'x' }))).toEqual(emptyAdaptive());
    const text = JSON.stringify({
      version: 1,
      events: [
        event(), null, 'x', event({ course: 'Bad Id' }), event({ level: 'create' as never }), event({ day: '2026-02-30' }),
        event({ at: Number.NaN }), event({ at: 1 }), { ...event(), correct: 'yes' }, event({ item: 'x'.repeat(65) }),
        { ...event({ item: 'item-2' }), question: 'what is 2 + 2?', extra: 1 },
      ],
    });
    const parsed = parseAdaptive(text);
    expect(parsed.events.map((e) => e.item)).toEqual(['item-1', 'item-2']);
    expect(Object.keys(parsed.events[1]!)).not.toContain('question');
  });

  it('keeps only valid technique and option counts', () => {
    const [kept] = parseAdaptive(JSON.stringify({ version: 1, events: [event({ technique: 'matching', options: 4 })] })).events;
    expect(kept).toMatchObject({ technique: 'matching', options: 4 });
    const [dropped] = parseAdaptive(JSON.stringify({ version: 1, events: [{ ...event(), technique: 'guessing', options: 99 }] })).events;
    expect(dropped).not.toHaveProperty('technique');
    expect(dropped).not.toHaveProperty('options');
  });

  it('keeps a valid activity name and drops an invalid one', () => {
    const [kept] = parseAdaptive(JSON.stringify({ version: 1, events: [event({ activity: 'is-this-safe' })] })).events;
    expect(kept).toMatchObject({ activity: 'is-this-safe' });
    const [dropped] = parseAdaptive(JSON.stringify({ version: 1, events: [{ ...event(), activity: 'Not An Id!' }] })).events;
    expect(dropped).not.toHaveProperty('activity');
  });

  it('caps events per item and overall, keeping the newest', () => {
    const many = Array.from({ length: MAX_PER_ITEM + 7 }, (_, i) => event({ at: Date.UTC(2026, 9, 1 + i), day: `2026-10-${String(1 + i).padStart(2, '0')}` }));
    const capped = capEvents(many);
    expect(capped).toHaveLength(MAX_PER_ITEM);
    expect(capped.at(-1)!.at).toBe(Date.UTC(2026, 9, MAX_PER_ITEM + 7));
    const wide = Array.from({ length: MAX_EVENTS + 50 }, (_, i) => event({ item: `item-${i}`, at: Date.UTC(2026, 0, 1) + i * 1000 }));
    const cappedWide = capEvents(wide);
    expect(cappedWide).toHaveLength(MAX_EVENTS);
    expect(cappedWide.at(-1)!.item).toBe(`item-${MAX_EVENTS + 49}`);
  });

  it('keeps an item\'s first attempt and each later day\'s first try when trimming', () => {
    // A first wrong answer, then many right retries on the same day and one review a week later.
    const at = (d: number, n: number) => Date.UTC(2026, 10, d) + n * 1000;
    const history = [
      event({ correct: false, day: '2026-11-01', at: at(1, 0) }),
      ...Array.from({ length: MAX_PER_ITEM + 5 }, (_, n) => event({ correct: true, day: '2026-11-01', at: at(1, n + 1) })),
      event({ correct: true, day: '2026-11-08', at: at(8, 0) }),
    ];
    const capped = capEvents(history);
    expect(capped).toHaveLength(MAX_PER_ITEM);
    expect(capped[0]).toMatchObject({ correct: false, day: '2026-11-01' });
    expect(capped.some((e) => e.day === '2026-11-08')).toBe(true);
    expect(capped.map((e) => e.at)).toEqual([...capped.map((e) => e.at)].sort((a, b) => a - b));
  });

  it('keeps an item\'s latest answer even after many review days', () => {
    const days = Array.from({ length: MAX_PER_ITEM + 2 }, (_, i) => event({ correct: true, day: `2026-10-${String(1 + i).padStart(2, '0')}`, at: Date.UTC(2026, 9, 1 + i) }));
    const lastDay = days.at(-1)!;
    const correction = event({ correct: false, day: lastDay.day, at: lastDay.at + 1000 });
    const other = Array.from({ length: MAX_PER_ITEM + 2 }, (_, i) => event({ item: 'other', day: `2026-10-${String(1 + i).padStart(2, '0')}`, at: Date.UTC(2026, 9, 1 + i) + 500 }));
    const capped = capEvents([...days, correction, ...other]);
    const mine = capped.filter((e) => e.item !== 'other');
    expect(mine).toHaveLength(MAX_PER_ITEM);
    expect(mine.at(-1)).toEqual(correction);
    expect(mine[0]).toEqual(days[0]);
    // Each item is capped on its own.
    expect(capped.filter((e) => e.item === 'other')).toHaveLength(MAX_PER_ITEM);
  });

  it('keeps the first wrong attempt with its later retry when the record is full', () => {
    const storage = memoryStorage();
    const first = event({ item: 'repeat', correct: false });
    const singles = Array.from({ length: MAX_EVENTS - 2 }, (_, i) => event({ item: `single-${i}`, at: first.at + (i + 1) * 1000 }));
    const retry = event({ item: 'repeat', at: first.at + (MAX_EVENTS - 1) * 1000 });
    expect(saveAdaptive(storage, { version: 1, events: [first, ...singles, retry] })).toBe(true);
    const after = recordAdaptiveEvent(storage, event({ item: 'new', at: first.at + MAX_EVENTS * 1000 }))!;
    expect(after.events).toHaveLength(MAX_EVENTS);
    expect(after.events.filter((e) => e.item === 'repeat')).toEqual([first, retry]);
    expect(readAdaptive(storage)).toEqual(after);
  });

  it('drops the whole history practised longest ago rather than only its first attempt', () => {
    const first = event({ item: 'old', correct: false });
    const history = [first, event({ item: 'old', at: first.at + 1000 }), event({ item: 'old', at: first.at + 2000 })];
    const recent = Array.from({ length: MAX_EVENTS - 2 }, (_, i) => event({ item: `single-${i}`, at: first.at + (i + 3) * 1000 }));
    const capped = capEvents([...history, ...recent]);
    expect(capped).toEqual(recent);
    expect(capEvents(capped)).toEqual(capped);
  });

  it('reads at most a bounded slice of an oversized value', () => {
    const huge = Array.from({ length: MAX_EVENTS * 3 }, (_, i) => event({ item: `item-${i}`, at: Date.UTC(2026, 0, 1) + i * 1000 }));
    expect(parseAdaptive(JSON.stringify({ version: 1, events: huge })).events.length).toBeLessThanOrEqual(MAX_EVENTS);
  });

  it('rejects an invalid event without saving and survives blocked storage', () => {
    const storage = memoryStorage();
    expect(recordAdaptiveEvent(storage, event({ day: 'today' }))).toBeNull();
    expect(storage.data).toEqual({});
    const blocked: KeyValueStorage = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } };
    expect(readAdaptive(blocked)).toEqual(emptyAdaptive());
    expect(saveAdaptive(blocked, { version: 1, events: [event()] })).toBe(false);
    expect(clearAdaptive(blocked)).toBe(false);
    expect(recordAdaptiveEvent(undefined, event())).toBeNull();
  });

  it('removes the key when saved empty or cleared', () => {
    const storage = memoryStorage();
    recordAdaptiveEvent(storage, event());
    expect(storage.data[ADAPTIVE_STORAGE_KEY]).toBeDefined();
    expect(clearAdaptive(storage)).toBe(true);
    expect(storage.data).toEqual({});
    recordAdaptiveEvent(storage, event());
    saveAdaptive(storage, emptyAdaptive());
    expect(storage.data).toEqual({});
  });

  it('is included in the progress export only when there is something, and forgotten with the rest', () => {
    const record = { version: 1 as const, events: [event()] };
    expect(JSON.parse(exportProgress(emptyProgress(), '2026-11-29', record)).adaptive.events).toHaveLength(1);
    expect(JSON.parse(exportProgress(emptyProgress(), '2026-11-29', emptyAdaptive()))).not.toHaveProperty('adaptive');
    const storage = memoryStorage({ [PROGRESS_STORAGE_KEY]: '{}' });
    recordAdaptiveEvent(storage, event());
    expect(forgetProgress(storage, [])).toBe(true);
    expect(storage.data[ADAPTIVE_STORAGE_KEY]).toBeUndefined();
  });
});

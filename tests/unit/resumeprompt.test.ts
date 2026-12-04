import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ResumeChoices } from '../../src/islands/ResumePrompt';
import { matchingResumePage, resumeDecision, resumePromptText, restoreResumeChoiceFocus, savedDayWords, shouldRecoverResumeFocus } from '../../src/islands/resume-prompt';
import type { ResumeSnapshot, ResumeTool } from '../../src/scripts/resume';

const NOW = new Date(2026, 10, 11, 12, 0, 0).getTime();
const snapshot = (tool: ResumeTool, overrides: Partial<ResumeSnapshot> = {}): ResumeSnapshot => ({
  version: 1,
  tool,
  page: '/learn/study-skills/' + tool,
  itemIndex: 2,
  totalItems: 5,
  answers: {},
  timer: null,
  phase: 'working',
  savedAt: NOW,
  ...overrides,
});

describe('resume prompt words and safe page matching', () => {
  it.each(['fill-in', 'cards', 'matching', 'organizer', 'label-it'] as const)('names the %s study mode and exact position', (tool) => {
    const words = resumePromptText(snapshot(tool), NOW);
    expect(words.heading).toBe('Pick up where you left off?');
    expect(words.summary.startsWith(tool[0]!.toUpperCase() + tool.slice(1).replaceAll('-', ' '))).toBe(true);
    expect(words.summary).toContain('question 3 of 5');
    expect(words.summary).toContain('saved today');
    expect(words.continueLabel).toBe('Continue question 3');
    expect(words.startOverLabel).toBe('Start over');
  });

  it('distinguishes a finished result from a working question', () => {
    const words = resumePromptText(snapshot('cards', { phase: 'results' }), NOW);
    expect(words.summary).toContain('results');
    expect(words.continueLabel).toBe('Continue with results');
  });

  it('describes a save from another calendar day, including just before midnight', () => {
    const lateYesterday = new Date(2026, 10, 10, 23, 55).getTime();
    const shortlyAfterMidnight = new Date(2026, 10, 11, 0, 5).getTime();
    expect(savedDayWords(lateYesterday, shortlyAfterMidnight)).toBe('saved yesterday');
    const older = new Date(2026, 10, 7, 12).getTime();
    expect(resumePromptText(snapshot('fill-in', { savedAt: older }), NOW).summary).toContain('saved 4 days ago');
  });

  it('uses a safe date fallback for malformed timestamps instead of displaying NaN', () => {
    expect(savedDayWords(NaN, NOW)).toBe('saved recently');
    expect(savedDayWords(Number.POSITIVE_INFINITY, NOW)).toBe('saved recently');
    expect(savedDayWords(Number.MAX_VALUE, NOW)).toBe('saved recently');
    expect(savedDayWords(NOW, Number.MAX_VALUE)).toBe('saved recently');
    expect(savedDayWords(NOW, NOW)).toBe('saved today');
  });

  it('only offers a save on its own path (an optional fragment is ignored)', () => {
    const current = snapshot('cards', { page: '/learn/study-skills/cards#sample' });
    expect(matchingResumePage(current, '/learn/study-skills/cards')).toBe(current);
    expect(matchingResumePage(current, '/learn/study-skills/fill-in')).toBeNull();
    expect(matchingResumePage(null, '/learn/study-skills/cards')).toBeNull();
  });
});

describe('resume choice transitions', () => {
  it('continues without trying to clear the saved snapshot', () => {
    expect(resumeDecision('continue')).toEqual({ action: 'continue', close: true, error: '' });
  });

  it('starts over only after the saved place has been cleared', () => {
    expect(resumeDecision('start-over', true)).toEqual({ action: 'start-over', close: true, error: '' });
  });

  it('keeps the prompt visible and reports blocked storage', () => {
    const choice = resumeDecision('start-over', false);
    expect(choice.action).toBeNull();
    expect(choice.close).toBe(false);
    expect(choice.error).toContain('could not clear');
  });

  it('only falls back to moving focus when the owning board did not', () => {
    expect(shouldRecoverResumeFocus(true)).toBe(false);
    expect(shouldRecoverResumeFocus(false)).toBe(true);
  });
});

/** DOM-shaped fakes test the actual focus search without adding a DOM dependency to Vitest. */
function fakeFocusWorld() {
  type StubNode = {
    isConnected: boolean;
    tabIndex: number;
    closest(selector: string): StubNode | null;
    getClientRects(): { length: number };
    querySelectorAll(selector: string): StubNode[];
    focus(options?: { preventScroll?: boolean }): void;
  };
  type StubDocument = {
    activeElement: StubNode | null;
    body: StubNode;
    documentElement: StubNode;
    defaultView: { getComputedStyle(node: StubNode): { visibility: string } };
    getElementById(id: string): StubNode | null;
  };
  const focusHistory: string[] = [];
  let doc: StubDocument;
  const node = (id: string): StubNode => {
    const result: StubNode = {
      isConnected: true,
      tabIndex: 0,
      closest: () => null,
      getClientRects: () => ({ length: 1 }),
      querySelectorAll: () => [],
      focus: (options) => {
        focusHistory.push(id + ':' + String(options?.preventScroll));
        doc.activeElement = result;
      },
    };
    return result;
  };
  const body = node('body');
  const main = node('main');
  const owner = node('owner');
  const activity = node('activity');
  const dismissedButton = node('dismissed-choice');
  dismissedButton.isConnected = false;
  owner.querySelectorAll = () => [activity];
  doc = {
    activeElement: dismissedButton,
    body,
    documentElement: node('html'),
    defaultView: { getComputedStyle: () => ({ visibility: 'visible' }) },
    getElementById: (id) => id === 'main' ? main : null,
  };
  return { doc, main, owner, body, activity, dismissedButton, focusHistory };
}

describe('actual focus recovery after choosing a resume action', () => {
  it.each(['continue', 'start-over'] as const)('moves keyboard focus to the study activity after %s closes', (choice) => {
    const f = fakeFocusWorld();
    expect(resumeDecision(choice).close).toBe(true);
    expect(f.doc.activeElement).toBe(f.dismissedButton);
    const moved = restoreResumeChoiceFocus(f.doc as unknown as Document, f.owner as unknown as HTMLElement);
    expect(moved).toBe(true);
    expect(f.doc.activeElement).toBe(f.activity);
    expect(f.doc.activeElement).not.toBe(f.body);
    expect(f.focusHistory).toEqual(['activity:true']);
  });

  it('does not steal focus that the owning board already moved to a valid control', () => {
    const f = fakeFocusWorld();
    f.doc.activeElement = f.activity;
    expect(restoreResumeChoiceFocus(f.doc as unknown as Document, f.owner as unknown as HTMLElement)).toBe(false);
    expect(f.doc.activeElement).toBe(f.activity);
    expect(f.focusHistory).toEqual([]);
  });

  it('skips hidden or detached choices and falls back to the main landmark', () => {
    const f = fakeFocusWorld();
    f.activity.getClientRects = () => ({ length: 0 });
    expect(restoreResumeChoiceFocus(f.doc as unknown as Document, f.owner as unknown as HTMLElement)).toBe(true);
    expect(f.doc.activeElement).toBe(f.main);
    expect(f.main.tabIndex).toBe(-1);
    expect(f.focusHistory).toEqual(['main:true']);
  });
});

describe('accessible shared prompt markup', () => {
  it('shows two native 44px decision buttons and a labelled section', () => {
    const html = renderToStaticMarkup(createElement(ResumeChoices, {
      snapshot: snapshot('cards', { answers: { 'sample-item': '[sample response]' } }),
      problem: '',
      onContinue: () => {},
      onStartOver: () => {},
    }));
    expect(html).toContain('aria-labelledby="cueory-resume-heading"');
    expect(html).toContain('aria-describedby="cueory-resume-summary"');
    expect(html).toContain('id="cueory-resume-summary"');
    expect(html).toContain('Pick up where you left off?');
    expect(html).toContain('Continue question 3');
    expect(html).toContain('Start over');
    expect(html.match(/<button\b/g)).toHaveLength(2);
    expect(html.match(/min-h-11/g)).toHaveLength(2);
    expect(html).not.toContain('[sample response]');
    expect(html).not.toContain('sample-item');
  });

  it('announces a failed start-over when storage cannot be cleared', () => {
    const html = renderToStaticMarkup(createElement(ResumeChoices, {
      snapshot: snapshot('fill-in'),
      problem: resumeDecision('start-over', false).error,
      onContinue: () => {},
      onStartOver: () => {},
    }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('could not clear the saved place');
  });
});

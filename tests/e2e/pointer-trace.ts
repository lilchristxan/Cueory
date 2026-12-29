import type { Page } from '@playwright/test';

/**
 * What the page itself heard while a test held or hovered a control: pointer, mouse, focus and window events (where
 * each landed, and whether the browser or a script sent it) and every change to the watched attributes, each with the
 * milliseconds since the trace began.
 *
 * It adds no check and changes nothing on the page. Its only use is the message of a failed assertion. Safari's engine
 * and Firefox run only on GitHub (D-48), and a trace file from there can't always be opened, so the job log has to say
 * what happened: a hold that started late, one that was ended by an event the test never sent, or one that never began.
 */

/** The longest trace kept: the first events explain a failure, and a job log is no place for thousands of lines. */
export const POINTER_TRACE_LIMIT = 80;

export interface PointerTraceWatch {
  /** The element whose attributes are watched, as a CSS selector. */
  selector: string;
  attributes: readonly string[];
}

/** Starts (or restarts) the trace on the page as it is now. Call it just before the pointer action under test. */
export async function startPointerTrace(page: Page, watch?: PointerTraceWatch): Promise<void> {
  await page.evaluate(
    ({ limit, watched }) => {
      /** One attribute changing step after step with nothing else heard in between: kept as one line. */
      type Run = { name: string; from: string | null; to: string | null; steps: number; first: number; last: number };
      type Store = { entries: (string | Run)[]; dropped: number; began: number; stop: () => void };
      const host = window as unknown as { __pointerTrace?: Store };
      host.__pointerTrace?.stop();
      const began = performance.now();
      const controller = new AbortController();
      const store: Store = { entries: [], dropped: 0, began, stop: () => controller.abort() };
      host.__pointerTrace = store;
      const at = () => Math.round(performance.now() - began);
      const running = new Map<string, Run>();
      const keep = (entry: string | Run) => {
        if (store.entries.length >= limit) store.dropped += 1;
        else store.entries.push(entry);
      };
      const note = (text: string) => {
        running.clear();
        keep(`${at()} ${text}`);
      };
      const label = (target: EventTarget | null) => {
        if (target === window) return 'window';
        if (target === document) return 'document';
        if (!(target instanceof Element)) return 'nothing';
        return target.getAttribute('aria-label') ?? target.getAttribute('data-testid') ?? target.tagName.toLowerCase();
      };
      note(`trace began: window ${document.hasFocus() ? 'has' : 'lacks'} focus, page ${document.visibilityState}`);
      const options = { capture: true, signal: controller.signal };
      let lastMove = '';
      let lastOut = '';
      const pointer = (event: Event) => {
        const { clientX, clientY, isTrusted, relatedTarget, type } = event as MouseEvent;
        const where = `${label(event.target)} @${Math.round(clientX)},${Math.round(clientY)}`;
        // A resting pointer sends nothing; one that moves is noted once per place, not once per pixel.
        if (type === 'pointermove') {
          if (where === lastMove) return;
          lastMove = where;
        }
        let to = '';
        if (type === 'pointerout' || type === 'mouseout') {
          // Where a pointer went when it left a control: to another element, or off the page altogether.
          to = ` to ${relatedTarget ? label(relatedTarget) : 'outside the page'}`;
          // An engine sends both for one departure; the second says nothing new.
          if (type === 'mouseout' && lastOut === where + to) return;
          lastOut = where + to;
        }
        note(`${type} ${where}${to}${isTrusted ? '' : ' (from a script)'}`);
      };
      // pointerout and mouseout stand for pointerleave and mouseleave too: they bubble, so one line tells each departure.
      for (const type of [
        'pointerdown', 'pointerup', 'pointercancel', 'pointerout', 'pointermove', 'gotpointercapture', 'lostpointercapture',
        'mousedown', 'mouseup', 'mouseout', 'click', 'contextmenu',
      ]) {
        document.addEventListener(type, pointer, options);
      }
      for (const type of ['focusin', 'focusout']) {
        document.addEventListener(type, (event) => note(`${event.type} ${label(event.target)}`), options);
      }
      // The window's own blur and focus (it stops or becomes the active window) are heard only on the window.
      for (const type of ['blur', 'focus']) {
        window.addEventListener(type, (event) => { if (event.target === window) note(`window ${event.type}`); }, options);
      }
      document.addEventListener('visibilitychange', () => note(`page ${document.visibilityState}`), options);
      const element = watched ? document.querySelector(watched.selector) : null;
      if (watched && element) {
        const seen = new Map(watched.attributes.map((name) => [name, element.getAttribute(name)]));
        const observer = new MutationObserver(() => {
          for (const name of watched.attributes) {
            const value = element.getAttribute(name);
            const before = seen.get(name) ?? null;
            if (value === before) continue;
            seen.set(name, value);
            const run = running.get(name);
            if (run) {
              run.to = value;
              run.steps += 1;
              run.last = at();
            } else {
              const started: Run = { name, from: before, to: value, steps: 1, first: at(), last: at() };
              running.set(name, started);
              keep(started);
            }
          }
        });
        observer.observe(element, { attributes: true, attributeFilter: [...watched.attributes] });
        controller.signal.addEventListener('abort', () => observer.disconnect());
      } else if (watched) {
        note(`nothing matches ${watched.selector}, so no attribute is watched`);
      }
    },
    { limit: POINTER_TRACE_LIMIT, watched: watch ?? null },
  );
}

/** The trace so far as one block of text for an assertion message. Safe to call when no trace was started. */
export async function pointerTrace(page: Page, title: string): Promise<string> {
  try {
    const { lines, dropped, age } = await page.evaluate(() => {
      type Run = { name: string; from: string | null; to: string | null; steps: number; first: number; last: number };
      const store = (window as unknown as { __pointerTrace?: { entries: (string | Run)[]; dropped: number; began: number } })
        .__pointerTrace;
      if (!store) return { lines: ['no trace was started'], dropped: 0, age: 0 };
      const lines = store.entries.map((entry) => {
        if (typeof entry === 'string') return entry;
        const when = entry.steps === 1 ? `${entry.first}` : `${entry.first} to ${entry.last}`;
        return `${when} ${entry.name}: ${entry.from ?? 'none'} became ${entry.to ?? 'none'}${entry.steps === 1 ? '' : ` in ${entry.steps} steps`}`;
      });
      return { lines, dropped: store.dropped, age: Math.round(performance.now() - store.began) };
    });
    const more = dropped > 0 ? [`… and ${dropped} more`] : [];
    return [`${title} What the page heard, in milliseconds since the trace began (read at ${age}):`, ...lines, ...more].join('\n  ');
  } catch (error) {
    // The failure being explained matters more than its explanation: a page that is gone must not replace it.
    return `${title} The page could not say what it heard: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`;
  }
}

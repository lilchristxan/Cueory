/**
 * The worksheet's sample setups and answers. They are never imported by browser code: the build writes one file per item to
 * /learn/math/worksheet-answers/<n>.json (only where drafts may show), and WorksheetChecks fetches only the item a
 * student submits. They are labeled samples held for nurse review; real answers will come from a permission-checked RPC
 * (Task 2), never from this file.
 */
export interface WorksheetAnswer { setup: string; answer: string }

interface SheetItem { setup: string; answer: string }

/** Problems in order, then the bonus last, as plain setup/answer pairs. Runs at build time only. */
export function worksheetAnswerList(sheet: { problems: SheetItem[]; bonus: SheetItem }): WorksheetAnswer[] {
  return [...sheet.problems, sheet.bonus].map(({ setup, answer }) => ({ setup, answer }));
}

/** Read one fetched item; anything malformed counts as missing. */
export function readWorksheetAnswer(data: unknown): WorksheetAnswer | undefined {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined;
  const { setup, answer } = data as Record<string, unknown>;
  return typeof setup === 'string' && typeof answer === 'string' ? { setup, answer } : undefined;
}

/** Where item `index` (0-based: problems in order, then the bonus) is served. One file per item. */
export const worksheetAnswerUrl = (index: number): string => `/learn/math/worksheet-answers/${index + 1}.json`;

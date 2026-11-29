import { worksheet } from '../../content/samples/math-course/course.json';

/**
 * The worksheet's sample setups and answers. Loaded only when a student checks an item (a dynamic import from
 * WorksheetChecks), so they are never in the page's HTML. They are labeled samples held for nurse review; real
 * answers will come from a permission-checked RPC (Task 2), never from this file.
 */
export interface WorksheetAnswer { setup: string; answer: string }

export function worksheetAnswer(index: number): WorksheetAnswer | undefined {
  const item = index === worksheet.problems.length ? worksheet.bonus : worksheet.problems[index];
  return item ? { setup: item.setup, answer: item.answer } : undefined;
}

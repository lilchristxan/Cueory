/**
 * /learn/math/worksheet-answers.json: the worksheet's sample setups and answers, fetched by WorksheetChecks only when a
 * student checks an item, so they are never in the page or in any script. They are labeled samples held for nurse
 * review, so the file holds them only where drafts may show; a drafts-closed (live) build writes an empty list.
 * Real answers will come from a permission-checked RPC (Task 2), never from this file.
 */
import type { APIRoute } from 'astro';
import { loadCourse } from '../../../math/course';
import { draftsAllowed } from '../../../islands/anatomylab';
import { draftBuildEnv } from '../../../lessons/draftgate';
import { worksheetAnswerList } from '../../../math/worksheet-answers';

export const GET: APIRoute = async () => {
  const shown = draftsAllowed(draftBuildEnv(process.env));
  const body = shown ? worksheetAnswerList((await loadCourse()).worksheet) : [];
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};

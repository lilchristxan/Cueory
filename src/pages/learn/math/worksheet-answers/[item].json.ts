/**
 * /learn/math/worksheet-answers/<n>.json: one worksheet item's sample setup and answer, fetched by WorksheetChecks only
 * when a student submits that item, so checking one item never downloads the others, and none are in the page or in
 * any script. They are labeled samples held for nurse review, so the files exist only where drafts may show; a
 * drafts-closed (live) build writes none. Real answers will come from a permission-checked RPC (Task 2), never from here.
 */
import type { APIRoute, GetStaticPaths } from 'astro';
import { loadCourse } from '../../../../math/course';
import { draftsAllowed } from '../../../../islands/anatomylab';
import { draftBuildEnv } from '../../../../lessons/draftgate';
import { worksheetAnswerList, type WorksheetAnswer } from '../../../../math/worksheet-answers';

export const getStaticPaths: GetStaticPaths = async () => {
  if (!draftsAllowed(draftBuildEnv(process.env))) return [];
  return worksheetAnswerList((await loadCourse()).worksheet).map((answer, index) => ({ params: { item: String(index + 1) }, props: { answer } }));
};

export const GET: APIRoute = ({ props }) =>
  new Response(JSON.stringify((props as { answer: WorksheetAnswer }).answer), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });

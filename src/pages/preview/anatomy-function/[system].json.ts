/**
 * The anatomy lab's function text (Christian, 2026-11-28): /preview/anatomy-function/<system>.json, one file per body
 * system, read from content/anatomy-function/. The same gate as the lab page (src/islands/anatomylab.ts): builds that
 * may show drafts write every file; the live site's build writes only approved files for approved systems. Each file
 * carries the APA 7 references its entries cite, copied from sources.json, which is never written on its own.
 */
import type { APIRoute } from 'astro';
import { draftsAllowed, labDataForBuild } from '../../../islands/anatomylab';
import { functionFilesForBuild, type AnatomyFunctionFile, type AnatomySourcesFile } from '../../../islands/anatomyfunction';
import fixtureJson from '../../../../tests/fixtures/anatomy-fixture.json';

export function getStaticPaths() {
  const env = { WORKERS_CI: process.env.WORKERS_CI, WORKERS_CI_BRANCH: process.env.WORKERS_CI_BRANCH,
    CUEORY_ANATOMY_DRAFTS: process.env.CUEORY_ANATOMY_DRAFTS,
  };
  const systems = import.meta.glob('../../../../content/visuals/anatomy-*.json', { eager: true, import: 'default' });
  const approved = new Set(labDataForBuild(systems, fixtureJson, env).systems
    .filter((system) => system.status === 'approved').map((system) => system.key));
  const files = import.meta.glob<AnatomyFunctionFile | AnatomySourcesFile>('../../../../content/anatomy-function/*.json', { eager: true, import: 'default' });
  return [...functionFilesForBuild(files, approved, draftsAllowed(env))].map(([system, file]) => ({ params: { system }, props: { file } }));
}

export const GET: APIRoute = ({ props }) =>
  new Response(JSON.stringify((props as { file: AnatomyFunctionFile }).file), { headers: { 'Content-Type': 'application/json' } });

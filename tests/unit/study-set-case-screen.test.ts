/** The case screen plays a case that came out of a study-set file, with nothing but that item's own data (plan P4g). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import samples from '../../content/samples/math-cases.json';
import CaseStudy from '../../src/islands/medkit/CaseStudy';
import type { CaseSamples } from '../../src/lib/medkit/types';
import { casesToSet, setToCases } from '../../src/study-set/adapters/cases';
import { throughFile } from './study-set-roundtrip';

const file = samples as unknown as CaseSamples;
const { cases, skipped } = setToCases(throughFile(casesToSet(file, '2026-12-18T17:00:00Z')));
const nav = { module: 'injections-syringes', crumbs: [], backHref: '/learn/math', closeHref: '/learn/math', homeHref: '/learn/math' };
/** Text as React writes it into HTML. */
const inHtml = (text: string): string => renderToStaticMarkup(createElement('i', null, text)).slice(3, -4);

describe('the case screen', () => {
  it('gets every sample case from the file', () => {
    expect(skipped).toEqual([]);
    expect(cases.map(({ study }) => study.id)).toEqual(file.cases.map(({ id }) => id));
  });
  it.each(file.cases.map((study, index) => [study.id, study, index] as const))('%s shows its title, patient, rights and first prompt', (id, study, index) => {
    const { study: imported, labels, patients, rights } = cases[index]!;
    const html = renderToStaticMarkup(createElement(CaseStudy, { study: imported, labels, patients, rights, nav }));
    expect(html).toContain(`data-case-id="${id}"`);
    expect(html).toContain(`>${inHtml(study.title)}</`);
    expect(html).toContain(`<p class="mk-case-prompt">${inHtml(study.steps[0]!.prompt)}</p>`);
    expect(html).toContain(inHtml(file.patients.find((patient) => patient.id === study.patient)!.name));
    for (const { name } of file.rights) expect(html).toContain(`</span>${inHtml(name)}</li>`);
  });
});

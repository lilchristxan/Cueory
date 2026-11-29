import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Kind = 'sample' | 'placeholder' | 'documentation' | 'empty-sentinel' |
  'curriculum-metadata' | 'visual-source-metadata' | 'empty-video-placeholder' | 'approved-public-text';
type PublicFile = { kind: Kind; sha256: string };

// Public corpus at staging 1de038ad, with an explicitly reviewed 2026-11-14 metadata-only anatomy update.
// All 11 anatomy manifests were diffed against staging: ONLY the optional hierarchyTree classification was added,
// preserving all original labels, descriptions, sources, model files, and draft status. This fingerprint update
// does not publish or approve anatomy content. Christian still controls content review and publication.
// These fingerprints deliberately cover ALL bytes,
// including unknown/nested fields, CSV cells and prose, rather than guessing whether
// a sentence is clinical or whether an answer is real. A sample label alone must
// never authorize a new payload. Review changed content before updating this list;
// do not regenerate fingerprints just to make a failure pass.
// Curriculum outlines and sourced visual manifests are public metadata, not lessons.
const publicFiles: Record<string, PublicFile> = {
  'README.md': { kind: 'documentation', sha256: 'faf6c82dc0a62df7a442aec9480383dade356f483b702594d1e1dbb862e0d0e8' },
  // Anatomy lab function text (Christian, 2026-11-28): one draft file per body system, each entry written and then
  // independently fact-checked against the sources it links. fixture.json is made-up text for the browser tests.
  // Citation pass (2026-11-29): the checked systems gained "cite" records (where on the source page each fact is
  // stated, and who confirmed it) and sources.json (one APA 7 reference per source page). Every entry's "text" and
  // "sources" were compared with the previous fingerprinted files and are unchanged; no clinical text was added.
  'anatomy-function/digestive.json': { kind: 'visual-source-metadata', sha256: 'a401e038defddcbab00748e02f5e94bdb8ba5b699afc93dfee3844a03ef792a2' },
  'anatomy-function/fixture.json': { kind: 'sample', sha256: 'e715954934354694ddf13a501d8b9dce8af599443cb9fc3d47e7db1896b58d82' },
  'anatomy-function/heart.json': { kind: 'visual-source-metadata', sha256: '7a2635666252c5fab0fb989207269ea7c421fd4686b5dc1c5cec4ca9ece127d5' },
  'anatomy-function/kidneys.json': { kind: 'visual-source-metadata', sha256: '0850b85de96ebebed3109a3e40d5293f60cdddabde630047b2e9aece24b9d355' },
  'anatomy-function/lungs.json': { kind: 'visual-source-metadata', sha256: 'a4a251fcc3cbe27e695c45c299c99e9c7eb3770b78af4d02f86e963c757c7c90' },
  'anatomy-function/muscle.json': { kind: 'visual-source-metadata', sha256: '6c88923af5d7469aa58ea35a1c8b948442c190482f7157266c34d1745ef54f29' },
  'anatomy-function/nerves.json': { kind: 'visual-source-metadata', sha256: '65314524abe2384cc99646ce16a25597bbcd0e0d24999c367231f1f95ffc5c4e' },
  'anatomy-function/nervous.json': { kind: 'visual-source-metadata', sha256: 'fe6746c34174240dd07a1243e7657505f0058f0d882f0a06626de6ad3372d715' },
  'anatomy-function/skeleton-axial.json': { kind: 'visual-source-metadata', sha256: '8c5a0d8f85fa339733953c30053fe24cab3fc5337e0d195e59b88cbb723ca500' },
  'anatomy-function/skeleton-limbs.json': { kind: 'visual-source-metadata', sha256: '867ef43900da6b7ac02db3ea8f4afe44fb6f9c06fc36a6a60f2231ffa50748f1' },
  'anatomy-function/skin.json': { kind: 'visual-source-metadata', sha256: '0eb73147422e4f8a6fb0c0a3e8a6beef2ee008de3fa81de713e5ae8c77dc0078' },
  'anatomy-function/sources.json': { kind: 'visual-source-metadata', sha256: '584ade0d656a23946071bc18c3abb31d4450435445b5364161ea7fc685ca47d0' },
  'anatomy-function/vessels.json': { kind: 'visual-source-metadata', sha256: 'fabbb8e948100bdcb862077df422370d8c360c7e149316732c0431cd5471e04a' },
  'batches/.gitkeep': { kind: 'empty-sentinel', sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  // Christian's own handwritten glove messages (24 Nov 2026), approved as public text; the labels, wording and photo
  // files are checked in tests/unit/glove-messages.test.ts.
  'gloves/messages.json': { kind: 'approved-public-text', sha256: '0a671d8dad984f8a101304b7f7ca56b2c558b4830c2c4301a3806f37da120112' },
  'breaks/ideas.json': { kind: 'sample', sha256: '106106dbc858aeb88c24540a9693f4709aa3f8fa646d44899414f54c3d95175e' },
  'cards/study-skills-01.json': { kind: 'placeholder', sha256: 'b418d781233bba743de42ef9aea130ce19cea87fabad5108a20915051a9d373f' },
  'curriculum/blocks-v4.csv': { kind: 'curriculum-metadata', sha256: 'e79f28456e35c5647f60d0e622d34b64c6c3d48d08a85edcb73590f50af1c33c' },
  'curriculum/objectives-pilot-v4.csv': { kind: 'curriculum-metadata', sha256: '7c138dc51f6d7fe4322880bcd4cceb1e5ecfa61c5413cb0671abca0f653cc54b' },
  'fill-in/study-skills-01.json': { kind: 'sample', sha256: '320de7b0406a7435a3fed0930cf24401c68068fe76ed123998a72b7524c7e197' },
  'games/cueword/sample-01.json': { kind: 'sample', sha256: 'aa135ae100c35acee664a27bdf57c45c46392af2044628c402b3e560a3f7534b' },
  'games/cueword/sample-02.json': { kind: 'sample', sha256: '3e4e71fe4bf23cfdb23391de241eac058f2d1f885a8f9f2fd0ead7ac0831d9dc' },
  'games/cueword/sample-03.json': { kind: 'sample', sha256: 'fa68b04f72ac96d6c69ec4f4026da1e58324c321b713cc049dc233a6d8275268' },
  'games/cueword/sample-04.json': { kind: 'sample', sha256: '409eb85025a4748e62c5efe1e604941d361934e0b9813b8c521a38655242fcf7' },
  'games/cueword/sample-05.json': { kind: 'sample', sha256: 'd2553b800a2b6de47cb2076cabed94410fbbc77275d151215447900a45fea21e' },
  'games/cueword/sample-06.json': { kind: 'sample', sha256: '59ae54e2d4f0444ade97715a2bda375490130aa0a12a74d309c4e1d52dcf1355' },
  'games/cueword/sample-07.json': { kind: 'sample', sha256: 'f539972377c0f258f12efeb33185a25ef177133f4f59888ef72c5b0fa6dcfc4e' },
  'games/cueword/sample-08.json': { kind: 'sample', sha256: 'e1f3c343d96335d54d2a9be3d44f157dc9c97b2274bba22925f961abae91cd31' },
  'games/cueword/sample-09.json': { kind: 'sample', sha256: '96b92ab74b7d8c59966151014d834a0092372aea6a12986364575f16fda835f1' },
  'games/hello-cards/starters.json': { kind: 'sample', sha256: '5dfe66be34dd395862022207a05e99258493b748495d77827d93f2ad8a70dae1' },
  'games/pulse/sample-01.json': { kind: 'sample', sha256: '21fe48be95247ade6abab397b393567a9d0b26dea723f7b6d9ad21147eaeda77' },
  'games/pulse/sample-02.json': { kind: 'sample', sha256: '34369f20c72fad6ebe79399702a5e8d676bcff414ebd68c10362c4040cd0d230' },
  'games/pulse/sample-03.json': { kind: 'sample', sha256: 'fec5c5e34138ebff7adf0c7df46f44aad3cd4cd5b358770192c2d2e76cd00059' },
  'games/pulse/sample-04.json': { kind: 'sample', sha256: 'e909a56bd2b7c88e06c5a934dff2a300ffdca2f8fb8be5af4981ba5880dec938' },
  'games/pulse/sample-05.json': { kind: 'sample', sha256: '280fbb551f387c3e8591547d2ac47cbd256b1e9fb4b2547d90ffa5988f7463ec' },
  'games/pulse/sample-06.json': { kind: 'sample', sha256: '39ebc95e0b2753fd20d1675adf3e8cb6c565bfcc108cb6064f9c82e7037dc129' },
  'games/pulse/sample-07.json': { kind: 'sample', sha256: '27c95b532b34f9299f7f5fd971eeca158bb37943cd3cebd0541723dc37a07ab6' },
  'games/pulse/sample-08.json': { kind: 'sample', sha256: 'e3022c1e7db3a03baf445060176d269c0aaf83d162273c81835e73cd5e47e181' },
  'games/pulse/sample-09.json': { kind: 'sample', sha256: 'b9dcf8d7ce165c64b54ac972a20c8b340e6f3d132416580e91d2c14ffb189d22' },
  'games/pulse/sample-10.json': { kind: 'sample', sha256: '461533e04c2843da7d6af15b0ee46408775feefb6b9b38ebd27ba98ee718c357' },
  'games/stat/sample.json': { kind: 'sample', sha256: '8e03334f92ce1e4827378f6f99c82b40f36e16a5db68259f84c378d442286c7c' },
  'games/suture/sample-01.json': { kind: 'sample', sha256: '6447d9809cf02771f315e54be7b9a26780ef11b990c5b85935a655e930305b64' },
  'games/suture/sample-02.json': { kind: 'sample', sha256: '64705e73e9405084c1f44643e743dcb82aab3a279bacc7083624aca88ea35f6c' },
  'games/suture/sample-03.json': { kind: 'sample', sha256: '9eda8a884553aa1c8618f9c009aaf974c192d2121eb792a1c73e64ecf4e61c6e' },
  'games/suture/sample-04.json': { kind: 'sample', sha256: '7948dbe093c8b1f548721a18a147f218af04c764806b14dea270ea6ad8f4d8ec' },
  'games/suture/sample-05.json': { kind: 'sample', sha256: 'b3c6ba7052da4d85f6cff881b78e86ee5ce777382996b7e59136dc28632d3dd2' },
  'games/suture/sample-06.json': { kind: 'sample', sha256: 'd56189466a526e5bdbacb4baa14ac58b6ab434dc7d2d368fdf3a698f335eafb8' },
  'games/triage/sample-01.json': { kind: 'sample', sha256: '6ca5563813b09625f10696830eca0139f852b362a150baaf3013caf4788acd94' },
  'games/triage/sample-02.json': { kind: 'sample', sha256: '8267d2eb64dda945efb5da0e51670323326f1d4b756c6822adbe66496564e801' },
  'games/triage/sample-03.json': { kind: 'sample', sha256: 'db4518b97bd15f6806d7d409c925811cecda3ed3478485bb20113b1e95a6dcf2' },
  'games/triage/sample-04.json': { kind: 'sample', sha256: '9de73bd5619c0cfbbaa80a1da34b4f70d994f336330797a4bb786951a6e2aa0b' },
  'games/triage/sample-05.json': { kind: 'sample', sha256: 'db3050ded57a4c4b7d53ec0e5389c0964c04ef58ea9186df91638098e2ddfc44' },
  'games/triage/sample-06.json': { kind: 'sample', sha256: 'aec1ead0e0efa4065f2ad71db9630164cedd633dcd478188a9fb2c6b34695e26' },
  'games/triage/sample-07.json': { kind: 'sample', sha256: 'f8a943ea37ae9494ba3bf1815c0158d7ed6dbf18a9011697c47040cc8215fbb5' },
  'label-it/study-skills-01.json': { kind: 'sample', sha256: '380109a1c13c28116d9f0cc58a2bbf42a1c8279d93500f84d6c0183eaa6b59f9' },
  'lessons/study-skills-01.json': { kind: 'placeholder', sha256: '9eff10936cdd78a2686350bc9e364c7eaab818d2d4da12c1c90afb3e1057bc03' },
  'organizer/study-skills-01.json': { kind: 'sample', sha256: 'fc9c698f5fa9461d52a5ad7cde7183aa00d50a9153197b83d86114916bf7823d' },
  'questions/study-skills-01.json': { kind: 'sample', sha256: 'cdb586ab4efc4fc1ef2b6e69f2c3e92b09e7f8aad797c3ae6361260d2f7618d0' },
  // Lane 5 sheet templates: made-up everyday sample rows (the crossword and word path rows reuse public samples).
  // Math course question pages: made-up sample problems, held for nurse review.
  'samples/math-practice.json': { kind: 'sample', sha256: '1fefedd48d62d36dfc04b37855bed2760f9ec60eb3e605691208d97ee2e1c2ee' },
  'samples/math-course/course.json': { kind: 'sample', sha256: '17d86dce2de829a704d258aac424a08f43ba3792670d52bd4e90478260720125' },
  'samples/templates/crossword.csv': { kind: 'sample', sha256: '21800bb12de51474d1470bcdf0782f4462cc5e57028400ba38a4908f3a3f78a3' },
  'samples/module-path/study-skills.json': { kind: 'sample', sha256: 'fc61e2f8a1549d1e7631d8fe06b1393e057a1bbd99aadf2a22341473838a5e96' },
  'samples/preview/picnic-module.json': { kind: 'sample', sha256: '3f757c5e7ab2a491a5c37d361b72eb973a588160f7cc5833ca3d16223a2d60da' }, // everyday labeled sample for /preview/module-path
  'samples/templates/lesson-board.json': { kind: 'sample', sha256: '6941891e167effea10e04ddcbf5194277917e7717f5294d9cf5be1383aed016e' },
  'samples/templates/pillo.csv': { kind: 'sample', sha256: '9dc222f7565cab3fe61db7e2641e246d2aed26d4d10b3b215c9058b9b436d832' },
  'samples/templates/word-path.csv': { kind: 'sample', sha256: '96223e4c791d5267b85a4d24820d83bd39eb8393aa573299d484c40c6d5055d8' },
  'videos/study-skills-01.json': { kind: 'empty-video-placeholder', sha256: '81ea27e6b2ef303ee616d2f5a59ed78a71bc8b09c9b93599628bc659ee2a4893' },
  'visuals/anatomy-digestive.json': { kind: 'visual-source-metadata', sha256: 'c9d7b0661f72c54847e6b09dd41a2f603015b7e134388d5285e6e90b16e412bb' },
  'visuals/anatomy-heart.json': { kind: 'visual-source-metadata', sha256: 'f28ff59cd2313cef04d1a3cef51e668d51b940c9460c694f686c9c51d8f7f0e1' },
  'visuals/anatomy-kidneys.json': { kind: 'visual-source-metadata', sha256: '19a68f2749147a3c8595b0b587df6425b5f2f2d37883137ad1999cd6263a864f' },
  'visuals/anatomy-lungs.json': { kind: 'visual-source-metadata', sha256: 'dde50566069eab0d14a85f6f1aabdfc548615def406b19d5ab0e641f2d508f21' },
  'visuals/anatomy-muscle.json': { kind: 'visual-source-metadata', sha256: 'c55b62843a519d8b78fdb939d66ca5a9ff19d791716f050bc472e7a058baae57' },
  'visuals/anatomy-nerves.json': { kind: 'visual-source-metadata', sha256: 'd61528e1be852dd7b412956d7dd81d2d3a9d22a39830de83bb9740aef18370c9' },
  'visuals/anatomy-nervous.json': { kind: 'visual-source-metadata', sha256: '325d1e517056eb9c6f143e3ad33ebcf83125521c586d5a29d3407ac056684bc6' },
  'visuals/anatomy-skeleton-axial.json': { kind: 'visual-source-metadata', sha256: '5f7302db33ce070ab904e6fda73ff740e56f3620015dac86a5cf740752236fbc' },
  'visuals/anatomy-skeleton-limbs.json': { kind: 'visual-source-metadata', sha256: '0349bed6b731cf4ba4e081e0adfc17be431974a02e35f4cf5e61a9890ff6ef8f' },
  'visuals/anatomy-skin.json': { kind: 'visual-source-metadata', sha256: 'ef10d3cd083ed6a2b2af560b07a18054934c2ff2b14f05f4ae9347d8fd9bc3c6' },
  'visuals/anatomy-vessels.json': { kind: 'visual-source-metadata', sha256: '76f4ec1207a053aed754f07cdd9b91cdd38d1008e702ea6a5836fd5c16ee60ad' },
  // Licence records for outside illustrations (Servier Medical Art, Christian 2026-11-26): titles, links and hashes only.
  'images/servier-math-objects.json': { kind: 'visual-source-metadata', sha256: '69ba8356d432fbbab5e9225ece150825825df02005fa79e9f0eeea366fea906c' },
  'images/servier-respiratory.json': { kind: 'visual-source-metadata', sha256: '3d60e473cfdbb5942e55b3bd2f1d2ef61991b827bb7e4491d9efc350bc0107cf' },
  'visuals/fluid-compartments.json': { kind: 'visual-source-metadata', sha256: '2eae0645afe44a8a615704280bea45d3936e9d2af0056e769de92df7ebf774be' },
  'visuals/osmosis-fluid-shifts.json': { kind: 'visual-source-metadata', sha256: '4f8d84befcfcd5eb49502f5924525402fc175d119587769b378073309d026aa2' },
  'visuals/sodium-potassium-pump.json': { kind: 'visual-source-metadata', sha256: 'fb11c2fbf2b72d9dfada6c14537eb478ee86fd12cb529283a6a99c7007915ec3' },
};

function fingerprint(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function inspectFile(path: string, bytes: Buffer, inventory = publicFiles): string[] {
  if (!Object.hasOwn(inventory, path)) return [`${path}: unreviewed public content file`];
  const expected = inventory[path];
  // Never echo content in failures: an accidental private payload must not reach logs.
  const findings = fingerprint(bytes) === expected.sha256 ? [] : [`${path}: public content changed; review required`];
  if (expected.kind === 'empty-sentinel') {
    if (bytes.length !== 0) findings.push(`${path}: batch sentinel must stay empty`);
    return findings;
  }
  if (!path.endsWith('.json')) return findings;
  let record: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(bytes.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('object required');
    record = parsed as Record<string, unknown>;
  } catch {
    return [...findings, `${path}: valid JSON object required`];
  }
  if (expected.kind === 'sample' && !(record.status === 'sample' || (record.status === undefined && record.sample === true))) {
    findings.push(`${path}: explicit sample label required`);
  }
  if (expected.kind === 'approved-public-text' && record.status !== 'approved') {
    findings.push(`${path}: approved label required`);
  }
  if (expected.kind === 'placeholder' && record.status !== 'placeholder') {
    findings.push(`${path}: placeholder label required`);
  }
  if (/^(lessons|cards)\//.test(path) && ['draft', 'in_review'].includes(String(record.status))) {
    findings.push(`${path}: unreleased instructional content must stay private`);
  }
  if (path.startsWith('questions/')) {
    if (!Array.isArray(record.items) || record.items.some(item => !item || typeof item !== 'object' || item.status !== 'sample')) {
      findings.push(`${path}: every question must carry its own sample label`);
    }
  }
  if (expected.kind === 'empty-video-placeholder' && !(record.status === 'draft' && record.videoId === 'xxxxxxxxxxx' && record.captionsUrl === '' && record.transcriptUrl === '')) {
    findings.push(`${path}: video placeholder must remain empty`);
  }
  return findings;
}

function filesUnder(directory: string, prefix = ''): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = prefix + entry.name;
    if (entry.isSymbolicLink()) throw new Error(`${path}: content symlinks are not allowed`);
    if (entry.isDirectory()) return filesUnder(join(directory, entry.name), `${path}/`);
    if (!entry.isFile()) throw new Error(`${path}: unsupported content entry`);
    return [path];
  }).sort();
}

const contentRoot = join(process.cwd(), 'content');
describe('public content safety boundary', () => {
  it('inventories every content file, including CSV, prose, hidden files and batches', () => {
    expect(filesUnder(contentRoot)).toEqual(Object.keys(publicFiles).sort());
  });
  for (const path of Object.keys(publicFiles)) {
    it(`keeps ${path} within its reviewed public payload and label`, () => {
      expect(inspectFile(path, readFileSync(join(contentRoot, path)))).toEqual([]);
    });
  }

  const fixture = Buffer.from(JSON.stringify({ status: 'sample', items: [{ status: 'sample', key: ['A'], rationales: { A: 'Everyday sample only.' } }] }));
  const fixtureInventory: Record<string, PublicFile> = { 'questions/example.json': { kind: 'sample', sha256: fingerprint(fixture) } };
  it('accepts the exact labeled synthetic sample', () => {
    expect(inspectFile('questions/example.json', fixture, fixtureInventory)).toEqual([]);
  });
  it.each([
    { status: 'sample', metadata: { answer_key: ['synthetic-only'] } },
    { status: 'sample', items: [{ status: 'sample', key: ['B'], rationales: { B: 'Changed synthetic explanation.' } }] },
    { status: 'sample', items: [{ status: 'published', key: ['A'] }] },
    { status: 'published', items: [] },
    { items: [] },
  ])('rejects replaced payloads even when the outer label says sample (%#)', value => {
    expect(inspectFile('questions/example.json', Buffer.from(JSON.stringify(value)), fixtureInventory).length).toBeGreaterThan(0);
  });
  it.each(['questions/new.json', 'lessons/new.json', 'curriculum/new.csv', 'batches/private.json', '.hidden', 'payload.bin', '__proto__'])('rejects uninventoried files of every type: %s', path => {
    expect(inspectFile(path, Buffer.from('synthetic payload'))).toEqual([`${path}: unreviewed public content file`]);
  });
  it.each(['draft', 'in_review'])('rejects unreleased lessons even if a fingerprint is mistakenly refreshed: %s', status => {
    const bytes = Buffer.from(JSON.stringify({ status, sentences: [] }));
    const inventory: Record<string, PublicFile> = { 'lessons/example.json': { kind: 'placeholder', sha256: fingerprint(bytes) } };
    expect(inspectFile('lessons/example.json', bytes, inventory)).toContain('lessons/example.json: unreleased instructional content must stay private');
  });
  it('rejects CSV cell edits without parsing away quoted fields or multiline payloads', () => {
    const path = 'curriculum/example.csv';
    const bytes = Buffer.from('id,note\nexample,"public outline"\n');
    const inventory: Record<string, PublicFile> = { [path]: { kind: 'curriculum-metadata', sha256: fingerprint(bytes) } };
    expect(inspectFile(path, bytes, inventory)).toEqual([]);
    expect(inspectFile(path, Buffer.from('id,note\nexample,"synthetic answer\nsynthetic rationale"\n'), inventory)).toHaveLength(1);
  });
  it('reports paths and reasons without leaking malformed or changed payloads', () => {
    const marker = 'SYNTHETIC_PRIVATE_MARKER';
    const findings = inspectFile('questions/example.json', Buffer.from(marker), fixtureInventory);
    expect(findings).toHaveLength(2);
    expect(findings.join(' ')).not.toContain(marker);
  });
  it('does not let private batch data hide inside the tracked sentinel', () => {
    expect(inspectFile('batches/.gitkeep', Buffer.from('synthetic payload'))).toHaveLength(2);
  });
});

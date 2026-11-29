import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conventionalTint, TINT_TOKEN } from '../../src/islands/anatomycolours';

// Made-up names in the style of the data files: this test is about the word rules, not about anatomy.
describe('conventional colours for anatomical parts', () => {
  it('reads artery, vein and nerve from the words in a structure\'s name or group', () => {
    expect(conventionalTint('anatomy-vessels', 'sample artery', 'systemic artery')).toBe('artery');
    expect(conventionalTint('anatomy-vessels', 'sample vein', 'tributary of sample vein')).toBe('vein');
    expect(conventionalTint('anatomy-heart', 'ascending aorta', 'aorta')).toBe('artery');
    expect(conventionalTint('anatomy-heart', 'superior vena cava', 'human body')).toBe('vein');
    expect(conventionalTint('anatomy-digestive', 'sample branch', 'right portal vein')).toBe('vein');
    expect(conventionalTint('anatomy-digestive', 'sample branch', 'left hepatic artery')).toBe('artery');
    expect(conventionalTint('anatomy-nerves', 'sample nerve', 'nerve trunk')).toBe('nerve');
    expect(conventionalTint('anatomy-vessels', 'sample plexus', undefined)).toBe('nerve');
  });

  it('lets a structure\'s own name win over its group\'s name', () => {
    expect(conventionalTint('anatomy-vessels', 'sample vein', 'branch of sample artery')).toBe('vein');
    expect(conventionalTint('anatomy-vessels', 'sample artery', 'tributary of sample vein')).toBe('artery');
  });

  it('gives the pulmonary vessels the other colour, by the word or by the lungs system', () => {
    expect(conventionalTint('anatomy-vessels', 'right pulmonary artery', 'artery')).toBe('vein');
    expect(conventionalTint('anatomy-vessels', 'sample pulmonary vein', 'vein')).toBe('artery');
    expect(conventionalTint('anatomy-lungs', 'sample lobar vein', 'right upper lobar vein')).toBe('artery');
    expect(conventionalTint('anatomy-lungs', 'sample branch', 'intrapulmonary part of right pulmonary artery')).toBe('vein');
  });

  it('colours a whole system where the convention has one: muscles, nerves, bones, the brain, the heart, the skin', () => {
    expect(conventionalTint('anatomy-muscle', 'sample muscle', 'muscle of hand')).toBe('muscle');
    expect(conventionalTint('anatomy-nerves', 'sample branch', 'segment of neural tree organ')).toBe('nerve');
    // Christian, 2026-11-28: conventional colours for every part, white bones and a salmon-pink brain among them.
    expect(conventionalTint('anatomy-skeleton-axial', 'sample bone', 'flat bone')).toBe('bone');
    expect(conventionalTint('anatomy-skeleton-limbs', 'sample bone', 'tarsal bone')).toBe('bone');
    expect(conventionalTint('anatomy-nervous', 'sample lobe', 'left frontal lobe')).toBe('brain');
    expect(conventionalTint('anatomy-heart', 'sample wall', 'sample chamber')).toBe('heart');
    // "vein" inside another word is not the word.
    expect(conventionalTint('anatomy-skin', 'sample veined part', undefined)).toBe('skin');
  });

  it('reads the organ from a part\'s own words inside a system that holds several organs', () => {
    expect(conventionalTint('anatomy-lungs', 'sample segment', 'upper lobe of left lung')).toBe('lung');
    expect(conventionalTint('anatomy-lungs', 'sample segmental bronchial tree', 'bronchial tree')).toBe('airway');
    expect(conventionalTint('anatomy-lungs', 'trachea', undefined)).toBe('airway');
    expect(conventionalTint('anatomy-kidneys', 'sample kidney', 'urinary system')).toBe('kidney');
    expect(conventionalTint('anatomy-kidneys', 'urinary bladder', undefined)).toBe('bladder');
    expect(conventionalTint('anatomy-kidneys', 'urethra', undefined)).toBe('urethra');
    expect(conventionalTint('anatomy-kidneys', 'sample ureter', undefined)).toBe('ureter');
    expect(conventionalTint('anatomy-digestive', 'gallbladder', undefined)).toBe('gallbladder');
    expect(conventionalTint('anatomy-digestive', 'sample biliary tree', 'hepatic segment')).toBe('biliary');
    expect(conventionalTint('anatomy-digestive', 'sample pancreatic duct', undefined)).toBe('pancreas');
    expect(conventionalTint('anatomy-digestive', 'esophagus', undefined)).toBe('esophagus');
    expect(conventionalTint('anatomy-digestive', 'stomach', undefined)).toBe('stomach');
    expect(conventionalTint('anatomy-digestive', 'duodenum', undefined)).toBe('duodenum');
    expect(conventionalTint('anatomy-digestive', 'large intestine', undefined)).toBe('colon');
    expect(conventionalTint('anatomy-digestive', 'sample part of ileum', undefined)).toBe('smallBowel');
    expect(conventionalTint('anatomy-digestive', 'sample segment of liver', undefined)).toBe('liver');
    // A part's own word wins over its group's, and a vessel still wins over the organ it sits in.
    expect(conventionalTint('anatomy-digestive', 'sample part of jejunum', 'liver')).toBe('smallBowel');
    expect(conventionalTint('anatomy-digestive', 'sample branch', 'right portal vein')).toBe('vein');
    expect(conventionalTint('anatomy-heart', 'sample coronary artery', undefined)).toBe('artery');
  });

  it('gives cartilage, the brain\'s fluid spaces and its white matter their own colours', () => {
    expect(conventionalTint('anatomy-skeleton-axial', 'sample costal cartilage', 'rib cage')).toBe('cartilage');
    expect(conventionalTint('anatomy-nervous', 'sample ventricle', 'brain')).toBe('csf');
    expect(conventionalTint('anatomy-nervous', 'sample aqueduct', 'brain')).toBe('csf');
    expect(conventionalTint('anatomy-nervous', 'central canal of sample cord', undefined)).toBe('csf');
    expect(conventionalTint('anatomy-nervous', 'white matter of sample hemisphere', undefined)).toBe('whiteMatter');
    // The heart's ventricles are heart tissue, not fluid: the fluid words only count inside the brain and spinal cord.
    expect(conventionalTint('anatomy-heart', 'sample ventricle', 'heart')).toBe('ventricle');
    expect(conventionalTint('anatomy-digestive', 'sample hepatic duct', undefined)).toBe('biliary');
  });

  it('tints the pulmonary trunk like the other oxygen-poor vessels, and gives the heart\'s chambers and valves their own tints', () => {
    expect(conventionalTint('anatomy-heart', 'pulmonary trunk', 'human body')).toBe('vein');
    expect(conventionalTint('anatomy-heart', 'left atrium', 'heart')).toBe('atrium');
    expect(conventionalTint('anatomy-heart', 'wall of right atrium', 'wall of right side of heart')).toBe('atrium');
    expect(conventionalTint('anatomy-heart', 'right ventricle', 'right side of heart')).toBe('ventricle');
    expect(conventionalTint('anatomy-heart', 'papillary muscle of left ventricle', 'heart')).toBe('ventricle');
    expect(conventionalTint('anatomy-heart', 'anterior leaflet of mitral valve', 'heart')).toBe('valve');
    expect(conventionalTint('anatomy-heart', 'septal leaflet of tricuspid valve', 'right atrium')).toBe('valve');
    expect(conventionalTint('anatomy-heart', 'left anterior cusp of pulmonary valve', 'right ventricle')).toBe('valve');
    expect(conventionalTint('anatomy-heart', 'heart', 'human body')).toBe('heart');
  });

  // ── The real data and the real tokens ─────────────────────────────────────────────────────────────────────────────
  const tokensCss = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
  const whiteAt = tokensCss.indexOf(".lab-page[data-stage='white'] {");
  // The first declaration of each token is the one every stage starts from; the white stage's block comes later.
  const rootColours = new Map([...tokensCss.slice(0, whiteAt).matchAll(/^  (--anatomy-[a-z-]+):\s*(#[0-9a-f]{6});/gm)].map((m) => [m[1]!, m[2]!]));
  const whiteBlock = tokensCss.slice(whiteAt);
  const whiteOverrides = new Map(
    [...whiteBlock.slice(0, whiteBlock.indexOf('\n}')).matchAll(/(--anatomy-[a-z-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]),
  );
  const hex = (name: string) => (tokensCss.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`)) ?? [])[1]!;
  const stages = {
    black: { background: hex('--lab-charcoal'), colour: (token: string) => rootColours.get(token)! },
    white: { background: hex('--lab-ivory'), colour: (token: string) => whiteOverrides.get(token) ?? rootColours.get(token)! },
  };
  const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
  const luminance = (h: string) => { const [r, g, b] = rgb(h).map(channel) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a: string, b: string) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
  /** CIE76 colour difference: how far apart two colours look, in Lab space. */
  const lab = (h: string) => {
    const [r, g, b] = rgb(h).map(channel) as [number, number, number];
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)] as const;
  };
  const difference = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]!));

  const dataFiles = readdirSync(new URL('../../content/visuals/', import.meta.url)).filter((f) => /^anatomy-.*\.json$/.test(f));
  const systems = dataFiles.map((file) => {
    const data = JSON.parse(readFileSync(new URL(`../../content/visuals/${file}`, import.meta.url), 'utf8')) as {
      labels: { text: string; group?: string }[];
    };
    const key = file.replace(/^anatomy-|\.json$/g, '');
    return { key, tints: data.labels.map((label) => conventionalTint(key, label.text, label.group)) };
  });

  it('colours every structure in every body system: none is left in the lab\'s plain model colour', () => {
    expect(systems.length).toBeGreaterThanOrEqual(11);
    for (const system of systems) {
      expect(system.tints.filter((tint) => tint === null), system.key).toEqual([]);
    }
  });

  it('every colour stands out from the black stage and from the white stage (at least 2 to 1)', () => {
    for (const [stage, { background, colour }] of Object.entries(stages)) {
      for (const [tint, token] of Object.entries(TINT_TOKEN)) {
        expect(contrast(colour(token), background), `${tint} on the ${stage} stage`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('parts shown together in one system are easy to tell apart on either stage', () => {
    for (const [stage, { colour }] of Object.entries(stages)) {
      for (const system of systems) {
        const used = [...new Set(system.tints)].filter((tint): tint is NonNullable<typeof tint> => tint !== null);
        for (let i = 0; i < used.length; i += 1) {
          for (let j = i + 1; j < used.length; j += 1) {
            const apart = difference(colour(TINT_TOKEN[used[i]!]), colour(TINT_TOKEN[used[j]!]));
            expect(apart, `${used[i]} and ${used[j]} in ${system.key} on the ${stage} stage`).toBeGreaterThanOrEqual(12);
          }
        }
      }
    }
  });

  it('has a colour token for every tint, declared once, with at most one darker shade for the white stage', () => {
    for (const token of Object.values(TINT_TOKEN)) {
      const declared = tokensCss.match(new RegExp(`${token}:\\s*#[0-9a-f]{6};`, 'g')) ?? [];
      expect(rootColours.has(token), token).toBe(true);
      expect(declared.length, token).toBe(whiteOverrides.has(token) ? 2 : 1);
    }
  });
});

import { readFileSync } from 'node:fs';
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

  it('has a colour token for every tint, declared once in tokens.css', () => {
    const tokens = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
    for (const token of Object.values(TINT_TOKEN)) {
      expect(tokens.match(new RegExp(`${token}:\\s*#[0-9a-f]{6};`, 'g')), token).toHaveLength(1);
    }
  });
});
